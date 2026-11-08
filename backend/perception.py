"""Audio perception: fast Groq Whisper STT + instant acoustic prosody + background 4-5s Gemini emotion."""

import asyncio
import io
import json
import logging
import os
import re
import struct
import time
import wave
from typing import Any

import httpx
from google import genai
from google.genai import types
from groq import AsyncGroq

logger = logging.getLogger(__name__)

NEUTRAL_EMOTION: dict[str, str] = {
    "energy": "medium",
    "cues": "none",
    "tone": "neutral",
}

_NOISE_PATTERNS = {
    "",
    ".",
    "..",
    "...",
    "you",
    "thank you",
    "thank you.",
    "thanks.",
    "thanks for watching.",
    "bye.",
    "hmm",
    "uh",
    "um",
    "ah",
}

_STT_PROMPT = (
    "अरे यार, आज का plan क्या है? Main try karoon? Chill maar, tension मत ले, phone पर बात करते हैं।"
)

_EMOTION_PROMPT = (
    "Analyze the speaker's voice in this audio clip. "
    "Return ONLY a single JSON object with keys: "
    '{"energy":"low|medium|high","cues":"shaky voice, crying, sigh, laughter, loud/sharp, or none",'
    '"tone":"sad|angry|happy|tired|playful|flirty|neutral"}.'
)

# Minimum audio duration (seconds) before invoking Gemini emotion (~2.0s),
# and max window (5.0s) sent to Gemini so payload & latency stay bounded.
MIN_GEMINI_AUDIO_SECONDS = 2.0
MAX_GEMINI_AUDIO_SECONDS = 5.0
SAMPLE_RATE = 16000


def is_noise_transcript(text: str) -> bool:
    """Return True if transcript is empty, non-Hindi/English hallucination, or background noise."""
    cleaned = re.sub(r"\s+", " ", text.strip().lower())
    if len(cleaned) < 2:
        return True
    if cleaned in _NOISE_PATTERNS:
        return True
    stripped_tags = re.sub(r"[\[\(\*][^\]\)\*]*[\]\)\*]", "", cleaned).strip()
    if len(stripped_tags) < 2:
        return True
    # Accept Latin (English/Hinglish) and Devanagari (Hindi); reject unrelated scripts (Korean/Arabic/Tamil)
    valid_chars = sum(
        1
        for ch in stripped_tags
        if ("a" <= ch <= "z") or ("\u0900" <= ch <= "\u097f")
    )
    return valid_chars < 2


def _read_wav_pcm(wav_bytes: bytes) -> tuple[bytes, float]:
    """Parse WAV header (supports both Int16 PCM format=1 and Float32 format=3) -> (pcm_s16le, duration_s)."""
    if len(wav_bytes) >= 44 and wav_bytes[:4] == b"RIFF" and wav_bytes[8:12] == b"WAVE":
        pos = 12
        audio_fmt = 1
        sample_rate = SAMPLE_RATE
        bits_per_sample = 16
        data_bytes = b""
        while pos + 8 <= len(wav_bytes):
            chunk_id = wav_bytes[pos : pos + 4]
            chunk_size = struct.unpack_from("<I", wav_bytes, pos + 4)[0]
            chunk_start = pos + 8
            chunk_end = min(len(wav_bytes), chunk_start + chunk_size)
            if chunk_id == b"fmt " and chunk_end - chunk_start >= 16:
                audio_fmt, _channels, sample_rate, _byte_rate, _align, bits_per_sample = (
                    struct.unpack_from("<HHIIHH", wav_bytes, chunk_start)
                )
            elif chunk_id == b"data":
                data_bytes = wav_bytes[chunk_start:chunk_end]
                break
            pos = chunk_start + chunk_size + (chunk_size % 2)

        if data_bytes:
            if audio_fmt == 3 and bits_per_sample == 32:
                n_samples = len(data_bytes) // 4
                floats = struct.unpack_from(f"<{n_samples}f", data_bytes)
                ints = [max(-32768, min(32767, int(f * 32767.0))) for f in floats]
                pcm = struct.pack(f"<{n_samples}h", *ints)
                return pcm, n_samples / float(sample_rate or SAMPLE_RATE)
            if audio_fmt == 1 and bits_per_sample == 16:
                n_samples = len(data_bytes) // 2
                return data_bytes, n_samples / float(sample_rate or SAMPLE_RATE)

    with wave.open(io.BytesIO(wav_bytes), "rb") as wf:
        rate = wf.getframerate() or SAMPLE_RATE
        n_frames = wf.getnframes()
        pcm = wf.readframes(n_frames)
    return pcm, n_frames / float(rate)


def _slice_wav_tail(wav_bytes: bytes, max_seconds: float = MAX_GEMINI_AUDIO_SECONDS) -> bytes:
    """Trim WAV to at most the last `max_seconds` so Gemini stays fast."""
    try:
        pcm, duration = _read_wav_pcm(wav_bytes)
        if duration <= max_seconds:
            return wav_bytes
        max_bytes = int(max_seconds * SAMPLE_RATE) * 2
        trimmed_pcm = pcm[-max_bytes:]
        out = io.BytesIO()
        with wave.open(out, "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(SAMPLE_RATE)
            wf.writeframes(trimmed_pcm)
        return out.getvalue()
    except Exception:
        return wav_bytes


def extract_acoustic_features(wav_bytes: bytes) -> tuple[float, dict[str, str]]:
    """Extract instant (<1ms) vocal energy, pace, and dynamics from 16kHz PCM."""
    try:
        pcm, duration = _read_wav_pcm(wav_bytes)
        if len(pcm) < 320:
            return 0.0, dict(NEUTRAL_EMOTION)

        samples = struct.unpack(f"<{len(pcm) // 2}h", pcm)
        frame_len = 1600  # 100ms frames at 16kHz
        frame_rms: list[float] = []
        for i in range(0, len(samples) - frame_len + 1, frame_len):
            chunk = samples[i : i + frame_len]
            rms = (sum(s * s for s in chunk) / frame_len) ** 0.5
            frame_rms.append(rms)

        if not frame_rms:
            overall_rms = (sum(s * s for s in samples) / len(samples)) ** 0.5
            frame_rms = [overall_rms]

        active_rms_vals = [r for r in frame_rms if r > 300]
        speech_rms = (
            sum(active_rms_vals) / len(active_rms_vals)
            if active_rms_vals
            else sum(frame_rms) / len(frame_rms)
        )
        max_rms = max(frame_rms)
        active_ratio = len(active_rms_vals) / len(frame_rms)

        if speech_rms < 900:
            energy = "low"
        elif speech_rms > 3200:
            energy = "high"
        else:
            energy = "medium"

        # Expressiveness from dynamic range of active speech
        spread = (max_rms - speech_rms) / max(speech_rms, 1.0)
        cues: list[str] = []
        if energy == "low":
            cues.append("soft/quiet voice")
        elif energy == "high":
            cues.append("loud/animated voice")

        if active_ratio < 0.45 and duration >= 1.5:
            cues.append("slow/paused")
        elif active_ratio > 0.80 and duration >= 1.5:
            cues.append("fast/continuous")

        if spread > 1.4:
            cues.append("expressive")

        if energy == "low":
            tone = "tired"
        elif energy == "high" and spread > 1.2:
            tone = "happy"
        elif spread > 1.8:
            tone = "playful"
        else:
            tone = "neutral"

        return duration, {
            "energy": energy,
            "cues": ", ".join(cues) if cues else "none",
            "tone": tone,
        }
    except Exception:
        return 0.0, dict(NEUTRAL_EMOTION)


class PerceptionService:
    """Fast STT + instant acoustic prosody + non-blocking 4-5s Gemini emotion."""

    def __init__(self) -> None:
        groq_key = os.getenv("GROQ_API_KEY", "")
        gemini_key = os.getenv("GEMINI_API_KEY", "")
        self._sarvam_key = os.getenv("SARVAM_API_KEY", "")
        self._groq = AsyncGroq(api_key=groq_key, timeout=6.0, max_retries=1) if groq_key else None
        self._gemini = genai.Client(api_key=gemini_key) if gemini_key else None
        self._gemini_disabled = False
        # Rolling per-session state: (timestamp, emotion_dict) & audio buffer
        self._session_emotion: dict[str, tuple[float, dict[str, str]]] = {}
        self._pending_pcm: dict[str, bytearray] = {}

    async def transcribe_gemini_fallback(self, wav_bytes: bytes) -> str:
        """Fallback Hindi/Hinglish/English STT via Gemini if Groq STT times out."""
        if not self._gemini or self._gemini_disabled:
            return ""
        try:
            response = await asyncio.wait_for(
                self._gemini.aio.models.generate_content(
                    model="gemini-3.5-flash-lite",
                    contents=[
                        types.Part.from_bytes(data=wav_bytes, mime_type="audio/wav"),
                        "Transcribe the exact speech in Hindi or English. Return ONLY the spoken words, or empty string if silence.",
                    ],
                    config=types.GenerateContentConfig(temperature=0.0, max_output_tokens=120),
                ),
                timeout=5.0,
            )
            return (response.text or "").strip()
        except Exception as exc:
            logger.warning("Gemini STT fallback failed: %s", exc)
            return ""

    async def transcribe_sarvam(self, wav_bytes: bytes) -> str:
        """Optional India-native Hinglish/Hindi STT via Sarvam AI saaras:v3 (codemix)."""
        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                resp = await client.post(
                    "https://api.sarvam.ai/speech-to-text",
                    headers={"api-subscription-key": self._sarvam_key},
                    files={"file": ("audio.wav", wav_bytes, "audio/wav")},
                    data={"model": "saaras:v3", "mode": "codemix"},
                )
                if resp.status_code == 200:
                    return (resp.json().get("transcript") or "").strip()
                logger.warning("Sarvam STT HTTP %s: %s", resp.status_code, resp.text)
        except Exception as exc:
            logger.warning("Sarvam STT failed: %s", exc)
        return ""

    async def transcribe_groq(self, wav_bytes: bytes) -> str:
        """Fast Hindi/Hinglish STT using Groq whisper-large-v3-turbo."""
        if not self._groq:
            return ""
        try:
            result = await self._groq.audio.transcriptions.create(
                file=("audio.wav", wav_bytes, "audio/wav"),
                model="whisper-large-v3-turbo",
                language="hi",
                prompt=_STT_PROMPT,
                response_format="json",
                temperature=0.0,
            )
            return (getattr(result, "text", "") or "").strip()
        except Exception as exc:
            logger.warning("Groq STT failed: %s", exc)
            return ""

    async def _run_gemini_emotion_bg(self, session_id: str, wav_bytes: bytes) -> None:
        """Background Gemini 3.5 Flash Lite emotion analysis on a 2-5s window."""
        if not self._gemini or self._gemini_disabled:
            return
        sliced = _slice_wav_tail(wav_bytes, MAX_GEMINI_AUDIO_SECONDS)
        try:
            response = await asyncio.wait_for(
                self._gemini.aio.models.generate_content(
                    model="gemini-3.5-flash-lite",
                    contents=[
                        types.Part.from_bytes(data=sliced, mime_type="audio/wav"),
                        _EMOTION_PROMPT,
                    ],
                    config=types.GenerateContentConfig(
                        response_mime_type="application/json",
                        temperature=0.1,
                        max_output_tokens=80,
                    ),
                ),
                timeout=8.0,
            )
            raw = (response.text or "").strip()
            parsed: Any = json.loads(raw)
            if isinstance(parsed, list):
                parsed = parsed[0] if parsed and isinstance(parsed[0], dict) else {}
            if not isinstance(parsed, dict):
                return

            cues_val = parsed.get("cues", "none")
            cues_str = (
                ", ".join(str(x) for x in cues_val) or "none"
                if isinstance(cues_val, list)
                else str(cues_val)
            )
            emo = {
                "energy": str(parsed.get("energy", "medium")),
                "cues": cues_str,
                "tone": str(parsed.get("tone", "neutral")),
            }
            self._session_emotion[session_id] = (time.monotonic(), emo)
            logger.info("Background Gemini emotion [%s]: %s", session_id, emo)
        except Exception as exc:
            err_str = str(exc)
            if "API_KEY_INVALID" in err_str or "400" in err_str:
                logger.warning("Gemini API key invalid; disabling background Gemini.")
                self._gemini_disabled = True
            else:
                logger.warning("Background Gemini emotion error (%s): %r", type(exc).__name__, exc)

    def _maybe_schedule_gemini(self, session_id: str, wav_bytes: bytes) -> None:
        """Accumulate short clips into a 4-5s window and run Gemini without blocking."""
        if not self._gemini or self._gemini_disabled:
            return
        try:
            pcm, duration = _read_wav_pcm(wav_bytes)
        except Exception:
            return

        buf = self._pending_pcm.setdefault(session_id, bytearray())
        buf.extend(pcm)
        total_seconds = len(buf) / float(SAMPLE_RATE * 2)

        # Wait until we have at least 2.0s (or cap at 5.0s) before calling Gemini
        if total_seconds < MIN_GEMINI_AUDIO_SECONDS:
            return

        # Build WAV from accumulated 2-5s window and reset buffer
        max_bytes = int(MAX_GEMINI_AUDIO_SECONDS * SAMPLE_RATE) * 2
        window_pcm = bytes(buf[-max_bytes:])
        buf.clear()

        out = io.BytesIO()
        with wave.open(out, "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(SAMPLE_RATE)
            wf.writeframes(window_pcm)

        asyncio.create_task(self._run_gemini_emotion_bg(session_id, out.getvalue()))

    async def perceive(
        self, wav_bytes: bytes, session_id: str = "default"
    ) -> tuple[str, dict[str, str]]:
        """Run fast STT (Sarvam if configured, else Groq whisper-large-v3 Hindi) + instant prosody."""
        duration, acoustic = extract_acoustic_features(wav_bytes)
        self._maybe_schedule_gemini(session_id, wav_bytes)

        if self._sarvam_key:
            transcript = await self.transcribe_sarvam(wav_bytes)
            if not transcript:
                transcript = await self.transcribe_groq(wav_bytes)
        else:
            transcript = await self.transcribe_groq(wav_bytes)

        if not transcript:
            transcript = await self.transcribe_gemini_fallback(wav_bytes)

        # Merge recent (<45s) Gemini emotion if available, keeping instant acoustic energy/cues
        emotion = dict(acoustic)
        cached = self._session_emotion.get(session_id)
        if cached and (time.monotonic() - cached[0]) < 45.0:
            gem = cached[1]
            if gem.get("tone") and gem["tone"] != "neutral":
                emotion["tone"] = gem["tone"]
            if gem.get("cues") and gem["cues"] != "none":
                emotion["cues"] = (
                    f'{acoustic["cues"]}, {gem["cues"]}'
                    if acoustic["cues"] != "none"
                    else gem["cues"]
                )
        emotion["duration"] = f"{duration:.1f}s"
        return transcript, emotion
