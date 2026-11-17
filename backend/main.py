"""Aarvi FastAPI Backend."""

import json
import os
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from llm import ConversationBrain, parse_header

app = FastAPI(title="Aarvi Companion API")
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv("ALLOWED_ORIGINS", "*").split(","),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
sessions: dict[str, ConversationBrain] = {}


def get_brain(session_id: str) -> ConversationBrain:
    if session_id not in sessions:
        sessions[session_id] = ConversationBrain(max_history=12)
    return sessions[session_id]


class ChatRequest(BaseModel):
    content: str
    session_id: str = "default"


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/api/chat")
async def chat_endpoint(req: ChatRequest) -> dict[str, str]:
    text = req.content.strip()
    if not text:
        raise HTTPException(status_code=400, detail="Empty message")
    brain = get_brain(req.session_id)
    full_raw = ""
    async for delta in brain.stream_reply(text, mode="chat"):
        full_raw += delta
    _, clean_reply = parse_header(full_raw)
    clean_reply = clean_reply.strip()
    brain.add_assistant_message(clean_reply)
    return {"reply": clean_reply}


@app.websocket("/ws")
async def websocket_endpoint(ws: WebSocket, session_id: str = "default") -> None:
    await ws.accept()
    brain = get_brain(session_id)
    try:
        while True:
            raw = await ws.receive_text()
            data = json.loads(raw)
            if data.get("type") == "text":
                content = str(data.get("content", "")).strip()
                if content:
                    reply = ""
                    async for delta in brain.stream_reply(content, mode="chat"):
                        reply += delta
                    brain.add_assistant_message(reply.strip())
                    await ws.send_text(json.dumps({"type": "text_done", "content": reply.strip()}))
    except WebSocketDisconnect:
        pass
