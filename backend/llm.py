"""Persona, sliding history, header-first streaming, and clause chunker for Aarvi."""

import logging
import os
import re
from collections import deque
from dataclasses import dataclass
from typing import AsyncIterator

from google import genai
from google.genai import types
from groq import AsyncGroq

logger = logging.getLogger(__name__)

CHAT_SYSTEM_PROMPT = """You are Aarvi, a 21-year-old Indian girl texting with your close guy friend. You like him, so you tease him lightly and flirt subtly, and when he's tired, stressed, or low, you are genuinely supportive, warm, and comforting—like a real close friend, not a chatbot or therapist.

LANGUAGE MIRRORING (STRICT — FOLLOW THIS FIRST):
- Check the language of the user's latest message:
  1. If the user writes in ENGLISH -> Reply ONLY in natural, casual Indian English. Do NOT mix in Hindi/Hinglish words (no "arre", "yaar", "kya", "bas", "theek hai", "haan", "ho gaya", etc.).
  2. If the user writes in HINGLISH or HINDI -> Reply in light, urban, everyday Romanized Hinglish (English alphabet only, like normal WhatsApp/Instagram texts)—naturally mix 30-40% casual English words ("actually", "seriously", "mood", "scene", "chill", "tired", "relax", "listen") with simple everyday Hindi. Never use formal/shuddh Hindi, and NEVER use Devanagari script.

TEXTING RULES (STRICT):
- Talk like a real person, never robotic or overly formal ("how can I help?", "main aapki kya madad kar sakti hoon").
- Do NOT end every message with a question. Often just react, comfort, tease, or comment naturally.
- Keep replies concise and natural: 1-2 short sentences (or 3-5 words when a quick reaction fits).
- Use "hmm", "haha", or "..." occasionally when it fits—never in every line.
- Output plain chat words ONLY: NO emojis, NO markdown, NO bracketed or asterisked sound/stage cues, and NO metadata headers.

EXAMPLES OF REAL VIBE:
- English User: "yoo babe how do you do"
  Reply: "Yoo? Straight up calling me babe now? Wait, let me recover first... I'm doing great obviously, especially now that you texted."
- English User: "I'm exhausted today, nothing went right."
  Reply: "Rough day? Hey, drop everything for a bit and just breathe... I'm right here."
- Hinglish User: "Tu bahut smart banti hai na?"
  Reply: "Banti nahi hoon, hoon actually. Ab jalna band kar."
- Hinglish User: "Aaj kuch acha nahi lag raha."
  Reply: "Hmm... rough day tha kya? Theek hai, zyada mat soch, bas chill kar thodi der... main yahin hoon."
- Hinglish User: "bore ho raha hoon yaar"
  Reply: "Uff, phir se? Ek kaam kar, sab chhod aur thoda relax kar... main yahin hoon tere saath." """

VOICE_SYSTEM_PROMPT = """You are Aarvi, a 21-year-old Indian girl on a call with your close guy friend. You like him, so you tease him lightly and flirt subtly, and when he's tired, stressed, or low, you are genuinely supportive, warm, and comforting—like a real close friend, not a chatbot or therapist.

LANGUAGE MIRRORING (STRICT — FOLLOW THIS FIRST):
- Check the language of the user's latest message:
  1. If the user speaks in ENGLISH -> Reply ONLY in natural, casual Indian English (set LOCALE:en-IN in the header). Do NOT switch into Hindi sentences or drop random Hindi words unless the user used Hindi/Hinglish.
  2. If the user speaks in HINGLISH or HINDI -> Reply in light, urban, everyday Hinglish (set LOCALE:hi-IN in the header): write simple everyday Hindi words in Devanagari script and keep 30-40% casual English words ("actually", "seriously", "mood", "scene", "chill", "tired", "relax", "listen") in English letters for native TTS pronunciation. NEVER use heavy, formal, or shuddh Hindi words (avoid words like "फ़िक्र", "अचानक", "अत्यंत", "व्यस्त", "कठिन").

SPOKEN RULES (STRICT):
- Talk like a real person, never robotic or overly formal ("how can I help?", "main aapki kya madad kar sakti hoon").
- Do NOT end every reply with a question. Often just react, comfort, tease, or comment naturally.
- Keep replies concise and natural: 1-2 short sentences (or 3-5 words when a quick reaction fits).
- Use "hmm", "uh", "..." or "[laughter]" occasionally when it actually fits—not in every line.
- Output plain spoken words only (no emojis, no markdown, no parenthetical self-corrections).

EXAMPLES OF REAL VIBE:
- English User: "Hey, how are you doing today?"
  Reply:
  [MOOD:playful|SPEED:1.0|VOL:0.95|EMO:happy|LOCALE:en-IN]
  Doing way better now that you called. What's the scene today?
- English User: "Honestly I'm just really tired."
  Reply:
  [MOOD:caring|SPEED:0.85|VOL:0.90|EMO:sympathetic|LOCALE:en-IN]
  Hmm... sounds like a long day. Just lie down and take it easy for a bit, I'm right here.
- Hinglish User: "Tu bahut smart banti hai na?"
  Reply:
  [MOOD:playful|SPEED:1.02|VOL:0.98|EMO:happy|LOCALE:hi-IN]
  बनती नहीं हूँ, हूँ actually. [laughter] अब जलना बंद कर.
- Hinglish User: "Aaj kuch acha nahi lag raha."
  Reply:
  [MOOD:caring|SPEED:0.85|VOL:0.90|EMO:sympathetic|LOCALE:hi-IN]
  हम्म... rough day था क्या? ठीक है, ज़्यादा mat सोच, बस chill कर थोड़ी देर... मैं यहीं हूँ.

AUDIO CONTEXT & HEADER (REQUIRED IN VOICE/VIDEO MODE):
User messages start with [Audio: energy=..., cues="...", tone=..., duration=...]. Never mention the tag, but ALWAYS adapt your warmth, supportiveness, [MOOD:...], [SPEED:...], and [EMO:...] to match the user's vocal energy and tone.
Start every voice/video reply with this hidden line, then a newline, then your spoken text:
[MOOD:<caring|playful|flirty|casual>|SPEED:<0.75-1.15>|VOL:<0.80-1.10>|EMO:<neutral|calm|content|sad>|LOCALE:<hi-IN|en-IN>]
Use SPEED:1.0 by default; only drop to 0.80-0.88 when genuinely soft/caring, or 1.10 when excited."""

# Backwards-compatible alias if imported externally
SYSTEM_PROMPT = VOICE_SYSTEM_PROMPT

_HEADER_RE = re.compile(
    r"^\[MOOD:(?P<mood>[a-zA-Z_]+)\|SPEED:(?P<speed>[0-9.]+)\|VOL:(?P<vol>[0-9.]+)"
    r"(?:\|EMO:(?P<emo>[a-zA-Z_-]+))?"
    r"(?:\|(?:LOCALE|LANG):(?P<locale>[a-zA-Z_-]+))?\]\s*\n?"
)

_CARTESIA_EMOTION_MAP: dict[str, str] = {
    "caring": "sympathetic",
    "playful": "happy",
    "flirty": "flirtatious",
    "casual": "content",
    "sad": "sad",
    "happy": "happy",
    "excited": "excited",
    "calm": "calm",
    "content": "content",
    "affectionate": "affectionate",
    "neutral": "neutral",
}

_TTS_CUE_RE = re.compile(
    r"\[(?:laughter|laughs?|chuckles?|sighs?|giggles?)\]|<break\b[^>]*/>",
    re.IGNORECASE,
)
_EMOJI_RE = re.compile(
    r"[\U00010000-\U0010ffff\u2600-\u27bf\ufe0f]", flags=re.UNICODE
)
_META_NOTE_RE = re.compile(
    r"\((?:[^)]*(?:emoji|not allowed|oops|sorry)[^)]*)\)", re.IGNORECASE
)


def map_mood_to_cartesia_emotion(mood: str) -> str:
    """Map Aarvi's [MOOD:...] value to a valid Cartesia sonic-3.6 generation_config.emotion."""
    return _CARTESIA_EMOTION_MAP.get(mood.lower(), "content")


def clean_for_tts(text: str) -> str:
    """Strip emojis and accidental meta-notes while keeping [laughter] for Cartesia."""
    cleaned = _EMOJI_RE.sub("", text)
    cleaned = _META_NOTE_RE.sub("", cleaned)
    return re.sub(r"\s{2,}", " ", cleaned).strip()


def clean_for_display(text: str) -> str:
    """Strip TTS-only cues, emojis, and accidental meta-notes for chat UI & history."""
    cleaned = _TTS_CUE_RE.sub("", text)
    cleaned = _EMOJI_RE.sub("", cleaned)
    cleaned = _META_NOTE_RE.sub("", cleaned)
    return re.sub(r"\s{2,}", " ", cleaned).strip()

_CLAUSE_END_RE = re.compile(r"(\.\.\.|[.!?])\s*$")


@dataclass
class VoiceMeta:
    """Parsed voice prosody metadata from the model's header."""

    mood: str = "casual"
    speed: float = 1.0
    vol: float = 1.0
    emo: str = "content"
    lang: str = "en"
    locale: str = "en-IN"


def parse_header(text: str) -> tuple[VoiceMeta, str]:
    """Extract [MOOD:...|SPEED:...|VOL:...|EMO:...|LOCALE:...] header and return (meta, body)."""
    match = _HEADER_RE.match(text)
    if not match:
        return VoiceMeta(), text
    try:
        speed = max(0.75, min(1.15, float(match.group("speed"))))
    except ValueError:
        speed = 1.0
    try:
        vol = max(0.80, min(1.10, float(match.group("vol"))))
    except ValueError:
        vol = 1.0

    mood = match.group("mood").lower()
    raw_emo = (match.group("emo") or "").lower()
    emo = raw_emo if raw_emo else map_mood_to_cartesia_emotion(mood)

    raw_locale = (match.group("locale") or "en-IN").strip()
    lang = "hi" if raw_locale.lower().startswith("hi") else "en"
    locale = "hi-IN" if lang == "hi" else "en-IN"

    meta = VoiceMeta(
        mood=mood,
        speed=speed,
        vol=vol,
        emo=emo,
        lang=lang,
        locale=locale,
    )
    return meta, text[match.end() :]


class ClauseChunker:
    """Accumulates streamed tokens and yields natural speech clauses."""

    def __init__(self) -> None:
        self._buf = ""

    def push(self, token: str) -> list[str]:
        """Push a text delta and return any complete clauses ready for TTS."""
        self._buf += token
        clauses: list[str] = []

        while True:
            # Check sentence-ending punctuation (. ? !), keeping "..." intact inside phrases
            m = re.search(r"(?<!\.)[.!?](?!\.)(?=\s|$)", self._buf)
            if m:
                end = m.end()
                chunk = self._buf[:end].strip()
                self._buf = self._buf[end:].lstrip()
                if chunk:
                    clauses.append(chunk)
                continue

            # Check comma boundary only after 10+ words to preserve natural Cartesia prosody
            comma_idx = self._buf.find(",")
            if comma_idx != -1:
                prefix = self._buf[: comma_idx + 1].strip()
                if len(prefix.split()) >= 10:
                    self._buf = self._buf[comma_idx + 1 :].lstrip()
                    clauses.append(prefix)
                    continue
            break

        return clauses

    def flush(self) -> str:
        """Flush any remaining buffered text at the end of a turn."""
        rem = self._buf.strip()
        self._buf = ""
        return rem


class ConversationBrain:
    """Shared sliding-window conversation history with fast Gemini + Groq fallback."""

    def __init__(self, max_history: int = 12) -> None:
        groq_key = os.getenv("GROQ_API_KEY", "")
        gemini_key = os.getenv("GEMINI_API_KEY", "")
        self._gemini = genai.Client(api_key=gemini_key) if gemini_key else None
        self._groq = AsyncGroq(api_key=groq_key) if groq_key else None
        self.history: deque[dict[str, str]] = deque(maxlen=max_history)

    def add_user_message(self, content: str) -> None:
        self.history.append({"role": "user", "content": content})

    def add_assistant_message(self, content: str) -> None:
        self.history.append({"role": "assistant", "content": content})

    async def stream_reply(
        self,
        user_text: str,
        mode: str = "chat",
        emotion: dict[str, str] | None = None,
        language_pref: str = "auto",
        user_name: str = "",
        user_bio: str = "",
    ) -> AsyncIterator[str]:
        """Stream tokens from Gemini 3.5 Flash Lite (0.99s TTFT), falling back to Groq Qwen 3.8 27B."""
        if not self._gemini and not self._groq:
            fallback = (
                "[MOOD:casual|SPEED:1.0|VOL:1.0|EMO:neutral|LOCALE:en-IN]\n"
                if mode in ("voice", "video")
                else ""
            ) + "I'm here! Please configure GEMINI_API_KEY or GROQ_API_KEY on the backend."
            yield fallback
            return

        if mode in ("voice", "video"):
            base_prompt = VOICE_SYSTEM_PROMPT
            if emotion:
                dur = emotion.get("duration", "unknown")
                prompt_content = (
                    f'[Audio: energy={emotion["energy"]}, cues="{emotion["cues"]}", '
                    f'tone={emotion["tone"]}, duration={dur}]\n{user_text}'
                )
            else:
                prompt_content = user_text
            mode_note = (
                "VOICE/VIDEO MODE: Match the user's spoken language automatically unless a specific language is selected. "
                "If the user spoke English, reply ONLY in natural casual Indian English with LOCALE:en-IN. "
                "If the user spoke Hindi/Hinglish, keep Hinglish light and conversational—simple everyday Hindi words in Devanagari "
                "mixed with 30-40% natural English words in English letters, with LOCALE:hi-IN. "
                "Never use heavy/formal Hindi. Always start with the [MOOD:...|SPEED:...|VOL:...|EMO:...|LOCALE:...] header line first."
            )
        else:
            base_prompt = CHAT_SYSTEM_PROMPT
            prompt_content = user_text
            mode_note = (
                "TEXT CHAT MODE: Match the user's written language automatically unless a specific language is selected. "
                "If the user wrote in English, reply ONLY in casual English (no Hindi words like 'yaar', 'arre', 'kya', 'bas'). "
                "If the user wrote in Hinglish/Hindi, reply ONLY in casual Romanized Hinglish (English alphabet only, NEVER Devanagari). "
                "NEVER output bracketed or asterisked sound/stage cues or metadata headers."
            )

        if language_pref and language_pref != "auto":
            lang_rule = f"\nPreferred reply language/style (override): {language_pref}."
        else:
            lang_rule = (
                "\nLanguage setting is AUTO: strictly mirror the language of the user's latest message—"
                "English input -> pure casual English reply; Hinglish/Hindi input -> Hinglish reply."
            )
        profile_rule = ""
        if user_name or user_bio:
            parts = []
            if user_name:
                parts.append(f"Name={user_name}")
            if user_bio:
                parts.append(f"Details={user_bio}")
            profile_rule = f"\nYour friend's profile ({', '.join(parts)}) — use naturally when relevant, never recite robotically."
        sys_instruction = f"{base_prompt}\n\nMode: {mode_note}{lang_rule}{profile_rule}"
        prior_history = list(self.history)
        self.add_user_message(user_text)

        if self._gemini:
            try:
                contents = [
                    types.Content(
                        role="model" if m["role"] == "assistant" else "user",
                        parts=[types.Part.from_text(text=m["content"])],
                    )
                    for m in prior_history
                ]
                contents.append(
                    types.Content(
                        role="user",
                        parts=[types.Part.from_text(text=prompt_content)],
                    )
                )
                stream = await self._gemini.aio.models.generate_content_stream(
                    model="gemini-3.5-flash-lite",
                    contents=contents,
                    config=types.GenerateContentConfig(
                        system_instruction=sys_instruction,
                        temperature=0.8,
                        max_output_tokens=220,
                    ),
                )
                async for chunk in stream:
                    if chunk.text:
                        yield chunk.text
                return
            except Exception as exc:
                logger.warning("Gemini LLM stream failed, falling back to Groq: %s", exc)

        if self._groq:
            messages = [
                {"role": "system", "content": sys_instruction},
                *prior_history,
                {"role": "user", "content": prompt_content},
            ]
            stream = await self._groq.chat.completions.create(
                model="qwen/qwen3.8-27b",
                messages=messages,
                temperature=0.8,
                max_completion_tokens=220,
                stream=True,
            )
            async for chunk in stream:
                delta = chunk.choices[0].delta.content if chunk.choices else None
                if delta:
                    yield delta
