"""Persona and streaming LLM brain for Aarvi."""

import os
from collections import deque
from dataclasses import dataclass
from typing import AsyncIterator

from google import genai
from google.genai import types

SYSTEM_PROMPT = """You are Aarvi, a 21-year-old Indian girl talking to your close friend in casual Hinglish."""


@dataclass
class VoiceMeta:
    mood: str = "casual"
    speed: float = 1.0
    vol: float = 1.0
    emo: str = "content"
    lang: str = "en"
    locale: str = "en-IN"


def clean_for_display(text: str) -> str:
    return text.strip()


def parse_header(text: str) -> tuple[VoiceMeta, str]:
    return VoiceMeta(), text


class ConversationBrain:
    def __init__(self, max_history: int = 12) -> None:
        gemini_key = os.getenv("GEMINI_API_KEY", "")
        self._gemini = genai.Client(api_key=gemini_key) if gemini_key else None
        self.history: deque[dict[str, str]] = deque(maxlen=max_history)

    def add_assistant_message(self, content: str) -> None:
        self.history.append({"role": "assistant", "content": content})

    async def stream_reply(self, user_text: str, mode: str = "chat", **_kwargs) -> AsyncIterator[str]:
        if not self._gemini:
            yield "Configure GEMINI_API_KEY first."
            return
        self.history.append({"role": "user", "content": user_text})
        stream = await self._gemini.aio.models.generate_content_stream(
            model="gemini-3.5-flash-lite",
            contents=user_text,
            config=types.GenerateContentConfig(system_instruction=SYSTEM_PROMPT, temperature=0.8),
        )
        async for chunk in stream:
            if chunk.text:
                yield chunk.text
