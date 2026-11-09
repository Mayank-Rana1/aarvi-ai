"""TTS streaming: Cartesia sonic-3.6 persistent WebSocket + Edge-TTS dev fallback."""

import asyncio
import base64
import json
import logging
import os
from typing import Awaitable, Callable

import edge_tts
import miniaudio
import websockets
from websockets.asyncio.client import ClientConnection

from llm import VoiceMeta, clean_for_display, clean_for_tts

logger = logging.getLogger(__name__)

CARTESIA_WS_URL = "wss://api.cartesia.ai/tts/websocket"
CARTESIA_VERSION = "2025-04-16"
DEFAULT_CARTESIA_VOICE = "694f9389-aac1-45b6-b726-9d9369183238"


class CartesiaWSClient:
    """Persistent WebSocket client for Cartesia sonic-3.6 (16kHz raw pcm_s16le)."""

    def __init__(self) -> None:
        self.api_key = os.getenv("CARTESIA_API_KEY", "")
        self.voice_id = os.getenv("CARTESIA_VOICE_ID", DEFAULT_CARTESIA_VOICE)
        self._ws: ClientConnection | None = None
        self._connect_lock = asyncio.Lock()
        self._send_lock = asyncio.Lock()
        self._reader_task: asyncio.Task[None] | None = None
        self._queues: dict[str, asyncio.Queue[bytes | None]] = {}

    async def ensure_connected(self) -> ClientConnection:
        async with self._connect_lock:
            if self._ws is not None:
                try:
                    # websockets >=13 exposes state; closed check via close_code
                    if self._ws.close_code is None:
                        return self._ws
                except Exception:
                    pass

            url = (
                f"{CARTESIA_WS_URL}?api_key={self.api_key}"
                f"&cartesia_version={CARTESIA_VERSION}"
            )
            self._ws = await websockets.connect(
                url,
                ping_interval=20,
                ping_timeout=20,
                open_timeout=20,
            )
            self._reader_task = asyncio.create_task(self._read_loop())
            return self._ws

    async def _read_loop(self) -> None:
        assert self._ws is not None
        try:
            async for raw_msg in self._ws:
                if isinstance(raw_msg, bytes):
                    continue
                data = json.loads(raw_msg)
                ctx_id = data.get("context_id")
                if not ctx_id or ctx_id not in self._queues:
                    continue
                msg_type = data.get("type")
                if msg_type == "chunk" and data.get("data"):
                    pcm = base64.b64decode(data["data"])
                    await self._queues[ctx_id].put(pcm)
                elif msg_type == "done" or data.get("done"):
                    await self._queues[ctx_id].put(None)
                elif msg_type == "error":
                    logger.warning("Cartesia WS error for %s: %s", ctx_id, data)
                    await self._queues[ctx_id].put(None)
        except asyncio.CancelledError:
            pass
        except Exception as exc:
            logger.warning("Cartesia WS read loop ended: %s", exc)
        finally:
            for q in self._queues.values():
                await q.put(None)

    def register_context(self, context_id: str) -> asyncio.Queue[bytes | None]:
        q: asyncio.Queue[bytes | None] = asyncio.Queue()
        self._queues[context_id] = q
        return q

    def unregister_context(self, context_id: str) -> None:
        self._queues.pop(context_id, None)

    async def send_clause(
        self,
        context_id: str,
        text: str,
        meta: VoiceMeta,
        continue_turn: bool,
        voice_id: str | None = None,
    ) -> None:
        ws = await self.ensure_connected()
        payload = {
            "model_id": "sonic-3.6",
            "transcript": clean_for_tts(text) if text else "",
            "voice": {"mode": "id", "id": voice_id or self.voice_id},
            "output_format": {
                "container": "raw",
                "encoding": "pcm_s16le",
                "sample_rate": 16000,
            },
            "language": meta.lang,
            "normalization": "hi-IN" if meta.lang == "hi" else "en-IN",
            "context_id": context_id,
            "continue": continue_turn,
            "add_transcript_timestamps": False,
            "generation_config": {
                "emotion": meta.emo,
                "speed": meta.speed,
                "volume": meta.vol,
            },
        }
        async with self._send_lock:
            await ws.send(json.dumps(payload))

    async def cancel_context(self, context_id: str) -> None:
        if self._ws is not None and self._ws.close_code is None:
            try:
                async with self._send_lock:
                    await self._ws.send(
                        json.dumps({"context_id": context_id, "cancel": True})
                    )
            except Exception as exc:
                logger.debug("Cartesia cancel failed: %s", exc)
        q = self._queues.get(context_id)
        if q is not None:
            await q.put(None)

    async def close(self) -> None:
        if self._reader_task:
            self._reader_task.cancel()
        if self._ws:
            await self._ws.close()
            self._ws = None


async def synthesize_edge_pcm(
    text: str,
    meta: VoiceMeta,
    on_chunk: Callable[[bytes], Awaitable[None]],
) -> None:
    """Free dev fallback: Edge-TTS decoded to raw pcm_s16le 16kHz mono."""
    cleaned = clean_for_display(text)
    if not cleaned:
        return
    voice = "hi-IN-SwaraNeural" if meta.lang == "hi" else "en-IN-NeerjaExpressiveNeural"
    rate_pct = int(round((meta.speed - 1.0) * 100))
    rate_str = f"{rate_pct:+d}%"

    communicate = edge_tts.Communicate(cleaned, voice=voice, rate=rate_str)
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
    # Stream in ~100ms chunks (3200 bytes at 16kHz 16-bit mono)
    chunk_size = 3200
    for i in range(0, len(pcm_bytes), chunk_size):
        await on_chunk(pcm_bytes[i : i + chunk_size])
        await asyncio.sleep(0)
