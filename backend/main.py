"""Aarvi FastAPI Backend — Text Chat, Real-Time Voice Call, and Simli Video Call."""

import asyncio
import json
import logging
import os
import uuid
from contextlib import asynccontextmanager
from typing import Any

import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from llm import (
    ClauseChunker,
    ConversationBrain,
    VoiceMeta,
    clean_for_display,
    parse_header,
)
from perception import PerceptionService, is_noise_transcript
from tts import CartesiaWSClient, synthesize_edge_pcm

load_dotenv()

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("aarvi")

TTS_MODE = os.getenv("TTS_MODE", "cartesia").lower()
SIMLI_API_URL = "https://api.simli.ai"

perception = PerceptionService()
cartesia = CartesiaWSClient()
sessions: dict[str, ConversationBrain] = {}


def get_brain(session_id: str) -> ConversationBrain:
    if session_id not in sessions:
        sessions[session_id] = ConversationBrain(max_history=12)
    return sessions[session_id]


@asynccontextmanager
async def lifespan(_app: FastAPI):
    yield
    await cartesia.close()


app = FastAPI(title="Aarvi Companion API", lifespan=lifespan)

allowed_origins = [
    o.strip() for o in os.getenv("ALLOWED_ORIGINS", "*").split(",") if o.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ChatRequest(BaseModel):
    content: str
    session_id: str = "default"


@app.get("/health")
async def health() -> dict[str, str]:
    """Keep-alive health endpoint for Render & GitHub Actions."""
    return {"status": "ok"}


@app.get("/api/voices")
async def list_voices() -> dict[str, Any]:
    """Return curated voice presets and supported language options."""
    default_id = os.getenv("CARTESIA_VOICE_ID", cartesia.voice_id)
    voices = [
        {
            "id": default_id,
            "name": "Meera",
            "tag": "Bright Companion",
        },
        {
            "id": "5619d38c-cf51-4d8e-9575-48f61a280413",
            "name": "Siya",
            "tag": "Warm & Casual",
        },
        {
            "id": "faf0731e-dfb9-4cfc-8119-259a79b27e12",
            "name": "Ananya",
            "tag": "Soft & Expressive",
        },
    ]
    # Deduplicate if CARTESIA_VOICE_ID matches one of the preset IDs
    seen: set[str] = set()
    unique_voices = []
    for v in voices:
        if v["id"] and v["id"] not in seen:
            seen.add(v["id"])
            unique_voices.append(v)

    return {
        "voices": unique_voices,
        "languages": [
            {"id": "auto", "label": "Auto"},
            {"id": "Hinglish", "label": "Hinglish"},
            {"id": "Hindi", "label": "Hindi"},
            {"id": "Indian English", "label": "English (India)"},
            {"id": "Punjabi", "label": "Punjabi"},
            {"id": "Marathi", "label": "Marathi"},
            {"id": "Gujarati", "label": "Gujarati"},
            {"id": "Tamil", "label": "Tamil"},
            {"id": "Telugu", "label": "Telugu"},
            {"id": "Bengali", "label": "Bengali"},
            {"id": "Kannada", "label": "Kannada"},
        ],
    }


@app.post("/api/simli-token")
async def create_simli_token() -> dict[str, Any]:
    """Mint a Simli WebRTC session token & ICE servers using server-side credentials."""
    api_key = os.getenv("SIMLI_API_KEY", "")
    face_id = os.getenv("SIMLI_FACE_ID", "")
    if not api_key or not face_id:
        raise HTTPException(
            status_code=500,
            detail="SIMLI_API_KEY or SIMLI_FACE_ID is not configured on the server.",
        )

    headers = {
        "Content-Type": "application/json",
        "x-simli-api-key": api_key,
    }
    token_payload = {
        "faceId": face_id,
        "handleSilence": True,
        "maxSessionLength": 3600,
        "maxIdleTime": 600,
    }

    async with httpx.AsyncClient(timeout=15.0) as client:
        token_resp = await client.post(
            f"{SIMLI_API_URL}/compose/token",
            json=token_payload,
            headers=headers,
        )
        if token_resp.status_code >= 400:
            logger.error("Simli token error %s: %s", token_resp.status_code, token_resp.text)
            raise HTTPException(
                status_code=502,
                detail="Failed to create Simli session token.",
            )
        token_data = token_resp.json()

        ice_servers: list[dict[str, Any]] = [
            {"urls": ["stun:stun.l.google.com:19302"]}
        ]
        try:
            ice_resp = await client.get(f"{SIMLI_API_URL}/compose/ice", headers=headers)
            if ice_resp.status_code == 200:
                parsed_ice = ice_resp.json()
                if isinstance(parsed_ice, list) and parsed_ice:
                    ice_servers = parsed_ice
        except Exception as exc:
            logger.debug("Simli ICE fetch fallback to Google STUN: %s", exc)

    return {
        "session_token": token_data.get("session_token"),
        "ice_servers": ice_servers,
    }


@app.post("/api/chat")
async def chat_endpoint(req: ChatRequest) -> dict[str, str]:
    """REST text chat endpoint sharing the same sliding conversation history."""
    text = req.content.strip()
    if not text:
        raise HTTPException(status_code=400, detail="Empty message")

    brain = get_brain(req.session_id)
    full_raw = ""
    async for delta in brain.stream_reply(text, mode="chat"):
        full_raw += delta

    _, clean_reply = parse_header(full_raw)
    clean_reply = clean_for_display(clean_reply)
    brain.add_assistant_message(clean_reply)
    return {"reply": clean_reply}


@app.websocket("/ws")
async def websocket_endpoint(ws: WebSocket, session_id: str = "default") -> None:
    await ws.accept()
    brain = get_brain(session_id)
    current_mode = "chat"
    selected_voice_id: str | None = None
    selected_language = "auto"
    user_name = ""
    user_bio = ""
    active_task: asyncio.Task[None] | None = None
    active_ctx: str | None = None
    ws_send_lock = asyncio.Lock()

    async def send_json(payload: dict[str, Any]) -> None:
        async with ws_send_lock:
            await ws.send_text(json.dumps(payload))

    async def send_bytes(data: bytes) -> None:
        async with ws_send_lock:
            await ws.send_bytes(data)

    async def cancel_active_turn() -> None:
        nonlocal active_task, active_ctx
        if active_ctx:
            ctx_to_cancel = active_ctx
            active_ctx = None
            await cartesia.cancel_context(ctx_to_cancel)
        if active_task and not active_task.done():
            active_task.cancel()
            try:
                await active_task
            except asyncio.CancelledError:
                pass
        active_task = None

    async def handle_text_turn(user_text: str) -> None:
        try:
            await send_json({"type": "status", "status": "composing"})
            raw_acc = ""
            header_stripped = False
            sent_len = 0

            async for delta in brain.stream_reply(
                user_text,
                mode="chat",
                language_pref=selected_language,
                user_name=user_name,
                user_bio=user_bio,
            ):
                raw_acc += delta
                if not header_stripped:
                    if "\n" in raw_acc or not raw_acc.startswith("["):
                        _, body = parse_header(raw_acc)
                        body = clean_for_display(body)
                        header_stripped = True
                        if body:
                            await send_json({"type": "text_delta", "delta": body})
                            sent_len = len(body)
                else:
                    _, body = parse_header(raw_acc)
                    body = clean_for_display(body)
                    new_part = body[sent_len:]
                    if new_part:
                        await send_json({"type": "text_delta", "delta": new_part})
                        sent_len = len(body)

            _, final_body = parse_header(raw_acc)
            final_body = clean_for_display(final_body)
            brain.add_assistant_message(final_body)
            await send_json({"type": "text_done", "content": final_body})
            await send_json({"type": "status", "status": "idle"})
        except asyncio.CancelledError:
            pass
        except Exception as exc:
            logger.exception("Text turn error: %s", exc)
            await send_json({"type": "status", "status": "idle"})

    async def handle_call_greeting(mode: str) -> None:
        """Speak an immediate natural opening greeting once voice/video call connects."""
        nonlocal active_ctx
        try:
            ctx_id = str(uuid.uuid4())
            active_ctx = ctx_id
            use_cartesia = TTS_MODE == "cartesia" and bool(os.getenv("CARTESIA_API_KEY"))

            greetings = {
                "voice": "हे! हाँ बोल, क्या scene है?",
                "video": "हे! आ गई मैं, बोल क्या हाल है?",
            }
            greeting_text = greetings.get(mode, "हे! हाँ बोल?")
            meta = VoiceMeta(
                mood="playful",
                speed=1.0,
                vol=0.95,
                emo="happy",
                lang="hi",
                locale="hi-IN",
            )

            audio_forward_task: asyncio.Task[None] | None = None
            if use_cartesia:
                pcm_queue = cartesia.register_context(ctx_id)

                async def _forward_cartesia() -> None:
                    first_chunk = True
                    try:
                        while True:
                            chunk = await pcm_queue.get()
                            if chunk is None:
                                break
                            if first_chunk:
                                first_chunk = False
                                await send_json({"type": "status", "status": "shaping"})
                            await send_bytes(chunk)
                    finally:
                        cartesia.unregister_context(ctx_id)

                audio_forward_task = asyncio.create_task(_forward_cartesia())
                await cartesia.send_clause(
                    ctx_id,
                    greeting_text,
                    meta,
                    continue_turn=False,
                    voice_id=selected_voice_id,
                )
                await audio_forward_task
            else:
                await send_json({"type": "status", "status": "shaping"})
                await synthesize_edge_pcm(greeting_text, meta, send_bytes)

            brain.add_assistant_message(greeting_text)
            await send_json({"type": "turn_done"})
            await send_json({"type": "status", "status": "breathing"})
        except asyncio.CancelledError:
            if active_ctx:
                await cartesia.cancel_context(active_ctx)
                active_ctx = None
        except Exception as exc:
            logger.exception("Call greeting error: %s", exc)
            await send_json({"type": "status", "status": "breathing"})
        finally:
            active_ctx = None

    async def handle_voice_turn(wav_bytes: bytes) -> None:
        nonlocal active_ctx
        try:
            await send_json({"type": "status", "status": "composing"})
            transcript, emotion = await perception.perceive(wav_bytes, session_id=session_id)
            if is_noise_transcript(transcript):
                await send_json({"type": "status", "status": "breathing"})
                return

            logger.info("Voice input | transcript=%r | emotion=%s", transcript, emotion)

            ctx_id = str(uuid.uuid4())
            active_ctx = ctx_id
            use_cartesia = TTS_MODE == "cartesia" and bool(os.getenv("CARTESIA_API_KEY"))

            audio_forward_task: asyncio.Task[None] | None = None
            if use_cartesia:
                pcm_queue = cartesia.register_context(ctx_id)

                async def _forward_cartesia() -> None:
                    first_chunk = True
                    try:
                        while True:
                            chunk = await pcm_queue.get()
                            if chunk is None:
                                break
                            if first_chunk:
                                first_chunk = False
                                await send_json({"type": "status", "status": "shaping"})
                            await send_bytes(chunk)
                    finally:
                        cartesia.unregister_context(ctx_id)

                audio_forward_task = asyncio.create_task(_forward_cartesia())

            raw_acc = ""
            header_parsed = False
            meta = VoiceMeta()
            chunker = ClauseChunker()
            spoken_parts: list[str] = []
            edge_first = True

            async def _dispatch_clause(clause: str, is_final: bool) -> None:
                nonlocal edge_first
                if not clause and is_final:
                    if use_cartesia:
                        await cartesia.send_clause(
                            ctx_id,
                            "",
                            meta,
                            continue_turn=False,
                            voice_id=selected_voice_id,
                        )
                    return
                if not clause:
                    return
                if use_cartesia:
                    await cartesia.send_clause(
                        ctx_id,
                        clause,
                        meta,
                        continue_turn=not is_final,
                        voice_id=selected_voice_id,
                    )
                else:
                    if edge_first:
                        edge_first = False
                        await send_json({"type": "status", "status": "shaping"})
                    await synthesize_edge_pcm(clause, meta, send_bytes)

            async for delta in brain.stream_reply(
                transcript,
                mode=current_mode,
                emotion=emotion,
                language_pref=selected_language,
                user_name=user_name,
                user_bio=user_bio,
            ):
                raw_acc += delta
                if not header_parsed:
                    if "\n" in raw_acc or (len(raw_acc) > 120) or not raw_acc.startswith("["):
                        meta, body = parse_header(raw_acc)
                        header_parsed = True
                        if body:
                            spoken_parts.append(body)
                            for clause in chunker.push(body):
                                await _dispatch_clause(clause, is_final=False)
                else:
                    spoken_parts.append(delta)
                    for clause in chunker.push(delta):
                        await _dispatch_clause(clause, is_final=False)

            if not header_parsed:
                meta, body = parse_header(raw_acc)
                if body:
                    spoken_parts.append(body)
                    for clause in chunker.push(body):
                        await _dispatch_clause(clause, is_final=False)

            tail = chunker.flush()
            await _dispatch_clause(tail, is_final=True)

            if audio_forward_task:
                await audio_forward_task

            full_spoken = clean_for_display("".join(spoken_parts))
            logger.info("Voice reply | meta=%s | text=%r", meta, full_spoken)

            if full_spoken:
                brain.add_assistant_message(full_spoken)
            await send_json({"type": "turn_done"})
            await send_json({"type": "status", "status": "breathing"})
        except asyncio.CancelledError:
            if active_ctx:
                await cartesia.cancel_context(active_ctx)
                active_ctx = None
            if audio_forward_task and not audio_forward_task.done():
                audio_forward_task.cancel()
        except Exception as exc:
            logger.exception("Voice turn error: %s", exc)
            if audio_forward_task and not audio_forward_task.done():
                audio_forward_task.cancel()
            await send_json({"type": "status", "status": "breathing"})
        finally:
            active_ctx = None

    try:
        while True:
            message = await ws.receive()
            if message["type"] == "websocket.disconnect":
                break

            if "text" in message and message["text"] is not None:
                try:
                    data = json.loads(message["text"])
                except json.JSONDecodeError:
                    continue

                msg_type = data.get("type")
                if msg_type == "mode":
                    new_mode = data.get("mode", "chat")
                    if new_mode in ("chat", "voice", "video"):
                        current_mode = new_mode
                elif msg_type == "call_start":
                    new_mode = data.get("mode", "voice")
                    if new_mode in ("voice", "video"):
                        current_mode = new_mode
                        await cancel_active_turn()
                        active_task = asyncio.create_task(handle_call_greeting(new_mode))
                elif msg_type == "settings":
                    if "voice_id" in data and data["voice_id"]:
                        selected_voice_id = str(data["voice_id"])
                    if "language" in data and data["language"]:
                        selected_language = str(data["language"])
                    if "user_name" in data:
                        user_name = str(data["user_name"] or "").strip()[:60]
                    if "user_bio" in data:
                        user_bio = str(data["user_bio"] or "").strip()[:240]
                elif msg_type == "clear":
                    await cancel_active_turn()
                    brain.history.clear()
                elif msg_type == "interrupt":
                    await cancel_active_turn()
                    await send_json({"type": "status", "status": "listening"})
                elif msg_type == "text":
                    content = str(data.get("content", "")).strip()
                    if content:
                        await cancel_active_turn()
                        active_task = asyncio.create_task(handle_text_turn(content))

            elif "bytes" in message and message["bytes"] is not None:
                wav_bytes = message["bytes"]
                if len(wav_bytes) > 44:
                    await cancel_active_turn()
                    active_task = asyncio.create_task(handle_voice_turn(wav_bytes))

    except WebSocketDisconnect:
        pass
    finally:
        await cancel_active_turn()
