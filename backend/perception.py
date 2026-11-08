"""Audio perception: Groq Whisper STT."""

import io
import logging
import os
import re
import wave

from groq import AsyncGroq

logger = logging.getLogger(__name__)

SAMPLE_RATE = 16000
_NOISE_PATTERNS = {"", ".", "..", "...", "you", "thank you", "thanks.", "bye.", "hmm"}
_STT_PROMPT = "अरे यार, आज का plan क्या है? Main try karoon?"


def is_noise_transcript(text: str) -> bool:
    cleaned = re.sub(r"\s+", " ", text.strip().lower())
    return len(cleaned) < 2 or cleaned in _NOISE_PATTERNS


class PerceptionService:
    def __init__(self) -> None:
        groq_key = os.getenv("GROQ_API_KEY", "")
        self._groq = AsyncGroq(api_key=groq_key, timeout=6.0) if groq_key else None

    async def transcribe_groq(self, wav_bytes: bytes) -> str:
        if not self._groq:
            return ""
        result = await self._groq.audio.transcriptions.create(
            file=("audio.wav", wav_bytes, "audio/wav"),
            model="whisper-large-v3-turbo",
            language="hi",
            prompt=_STT_PROMPT,
            response_format="json",
            temperature=0.0,
        )
        return (getattr(result, "text", "") or "").strip()

    async def perceive(self, wav_bytes: bytes, session_id: str = "default") -> tuple[str, dict[str, str]]:
        transcript = await self.transcribe_groq(wav_bytes)
        return transcript, {"energy": "medium", "cues": "none", "tone": "neutral"}
