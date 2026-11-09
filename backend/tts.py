"""TTS streaming: Edge-TTS dev synthesizer."""

import asyncio
from typing import Awaitable, Callable

import edge_tts
import miniaudio

from llm import VoiceMeta, clean_for_display


async def synthesize_edge_pcm(
    text: str,
    meta: VoiceMeta,
    on_chunk: Callable[[bytes], Awaitable[None]],
) -> None:
    cleaned = clean_for_display(text)
    if not cleaned:
        return
    voice = "hi-IN-SwaraNeural" if meta.lang == "hi" else "en-IN-NeerjaExpressiveNeural"
    communicate = edge_tts.Communicate(cleaned, voice=voice)
    mp3_buf = bytearray()
    async for chunk in communicate.stream():
        if chunk["type"] == "audio":
            mp3_buf.extend(chunk["data"])
    if not mp3_buf:
        return
    decoded = miniaudio.decode(
        bytes(mp3_buf),
        output_format=miniaudio.SampleFormat.SIGNED16,
        nchannels=1,
        sample_rate=16000,
    )
    pcm_bytes = bytes(decoded.samples)
    for i in range(0, len(pcm_bytes), 3200):
        await on_chunk(pcm_bytes[i : i + 3200])
        await asyncio.sleep(0)
