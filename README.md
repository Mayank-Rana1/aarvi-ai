# Aarvi

Real-time multimodal AI companion supporting **Text Chat**, **Low-Latency Voice Calls**, and **Live Lip-Synced Video Calls** in Hinglish, Hindi, and Indian English.

Built with a FastAPI + WebSocket streaming backend and a React + Vite + Tailwind CSS v4 frontend styled as a dark Instagram DM experience.

---

## Key Capabilities

- **Three Seamless Modes on Shared Memory**: Switch freely between text chat, voice call, and video call within the same `session_id`—all backed by a shared 12-turn sliding conversation window (`ConversationBrain`).
- **Natural Dual-Script Persona**:
  - **Text Chat**: Replies in casual Romanized Hinglish / English split into staggered DM bubbles with natural typing cadence.
  - **Voice & Video Calls**: Replies in Devanagari Hindi + English words for accurate Indian TTS pronunciation, prefixed by a hidden prosody control header (`MOOD`, `SPEED`, `VOL`, `EMO`, `LOCALE`).
- **Instant Barge-In / Interruption**: Client-side Silero VAD (`@ricky0123/vad-web`) detects user speech mid-reply, halts Web Audio playback or clears the Simli video audio buffer, sends `{"type": "interrupt"}`, and cancels both the active LLM stream and Cartesia TTS `context_id`.
- **Acoustic + Emotion Perception**: Combines sub-millisecond PCM acoustic analysis (RMS energy, speaking pace, dynamic spread) with non-blocking background Gemini emotion analysis over 2–5 s audio windows.
- **Voice Presets, Languages & Friend Profile**: Switch between curated Cartesia voice presets (`Meera`, `Siya`, `Ananya`), 11 language/style options (`Auto`, `Hinglish`, `Hindi`, `English (India)`, `Punjabi`, `Marathi`, `Gujarati`, `Tamil`, `Telugu`, `Bengali`, `Kannada`), and persist your name/bio/avatar locally while syncing context to the session.

---

## How Aarvi Talks (End-to-End Architecture)

```mermaid
flowchart LR
    Mic["Mic 16kHz + Silero VAD"] -->|WAV binary| WS["FastAPI /ws"]
    WS --> Perc["PerceptionService"]
    Perc -->|"<1ms PCM RMS"| Aco["Acoustic Prosody"]
    Perc -->|"Groq Whisper / Sarvam / Gemini fallback"| STT["Transcript"]
    Perc -.->|"2-5s async window"| GemEmo["Gemini Emotion Cache"]
    STT & Aco & GemEmo --> Brain["ConversationBrain (Gemini 3.5 Flash Lite / Groq Qwen 3.8)"]
    Brain -->|"Header + Token Stream"| Chunker["ClauseChunker"]
    Chunker -->|"Sentence/Clause"| TTS["Cartesia sonic-3.6 WS / Edge-TTS"]
    TTS -->|"16kHz pcm_s16le chunks"| WS
    WS -->|"Voice mode"| Player["Web Audio PcmStreamPlayer"]
    WS -->|"Video mode"| Simli["SimliClient WebRTC Avatar"]
```

### 1. Client Voice Activity Detection & Barge-In (`useAarviSession.ts`)
- `@ricky0123/vad-web` (`MicVAD`) runs locally in the browser using bundled Silero ONNX models (`public/vad/`).
- Configured with `positiveSpeechThreshold: 0.75`, `redemptionMs: 1056`, and `minSpeechMs: 384`.
- **`onSpeechStart`**: Immediately stops local `PcmStreamPlayer` (voice) or calls `simliClient.ClearBuffer()` (video), sends `{"type": "interrupt"}` over WebSocket, and shifts the UI orb to `listening`.
- **`onSpeechEnd`**: Encodes speech into 16 kHz mono 16-bit WAV (`utils.encodeWAV`) and sends raw binary bytes to `/ws`.

### 2. Speech & Emotion Perception (`backend/perception.py`)
- **Acoustic Feature Extraction (`<1 ms`)**: `extract_acoustic_features` slices 16 kHz PCM into 100 ms frames to measure active speech RMS energy (`low` / `medium` / `high`), active speech ratio (`slow/paused` vs `fast/continuous`), and dynamic spread (`expressive`).
- **STT Pipeline**:
  1. Uses **Sarvam AI `saaras:v3`** (`mode="codemix"`) if `SARVAM_API_KEY` is configured, otherwise **Groq `whisper-large-v3-turbo`** (`language="hi"` with a Hinglish/Devanagari prompt).
  2. Falls back to **Gemini `gemini-3.5-flash-lite`** if the primary STT returns empty.
  3. Filters silence and common Whisper hallucinations via `is_noise_transcript`.
- **Background Emotion Enrichment**: `_maybe_schedule_gemini` buffers short turns into 2.0–5.0 s PCM windows and invokes `gemini-3.5-flash-lite` asynchronously (`_run_gemini_emotion_bg`) so turn latency stays unaffected. Detected tone and vocal cues are cached per session for 45 s and merged into `[Audio: energy=..., cues="...", tone=..., duration=...]`.

### 3. Streaming Brain & Prosody Header (`backend/llm.py`)
- `ConversationBrain` streams from **`gemini-3.5-flash-lite`** with automatic fallback to Groq **`qwen/qwen3.8-27b`**.
- In `voice` and `video` modes, the model emits a single control line before speaking:
  ```text
  [MOOD:playful|SPEED:1.0|VOL:0.95|EMO:happy|LOCALE:hi-IN]
  हे! आ गई मैं, बोल क्या हाल है?
  ```
- `parse_header` clamps `SPEED` (`0.75–1.15`) and `VOL` (`0.80–1.10`) and maps moods (`caring`, `playful`, `flirty`, `casual`, etc.) to Cartesia emotion tags.
- `ClauseChunker` buffers streamed tokens and emits each complete sentence (or 10+ word comma clause, keeping `...` intact) immediately to TTS.

### 4. Real-Time TTS & Playback (`backend/tts.py`, `audioPlayer.ts`, `SimliClient`)
- **Cartesia `sonic-3.6` (`TTS_MODE=cartesia`)**: Maintains a persistent WebSocket connection (`CartesiaWSClient`), multiplexing concurrent/sequential clauses per turn via `context_id` and `continue` flags, outputting raw 16 kHz `pcm_s16le` audio with `hi-IN` / `en-IN` normalization. Calling `cancel_context` aborts in-flight synthesis immediately on barge-in.
- **Edge-TTS Fallback (`TTS_MODE=edge`)**: Uses `hi-IN-SwaraNeural` / `en-IN-NeerjaExpressiveNeural`, decodes MP3 to 16 kHz mono PCM via `miniaudio`, and streams 100 ms (`3200`-byte) chunks.
- **Voice Playback**: `PcmStreamPlayer` converts Int16 PCM chunks into scheduled Web Audio `AudioBufferSourceNode`s for gapless playback.
- **Video Avatar**: `POST /api/simli-token` fetches a Simli WebRTC session token and ICE servers using server-side credentials; incoming PCM chunks from `/ws` are piped straight into `SimliClient.sendAudioData(chunk)` for real-time lip-sync.

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Backend** | Python 3.11+, FastAPI, Uvicorn, WebSockets, `httpx`, `pydantic` |
| **STT & Emotion** | Groq (`whisper-large-v3-turbo`), Google GenAI (`gemini-3.5-flash-lite`), optional Sarvam AI (`saaras:v3`) |
| **LLM** | Google GenAI (`gemini-3.5-flash-lite`), Groq fallback (`qwen/qwen3.8-27b`) |
| **TTS** | Cartesia `sonic-3.6` (WebSocket PCM streaming), `edge-tts` + `miniaudio` fallback |
| **Frontend** | React 19, TypeScript, Vite 8, Tailwind CSS v4, `lucide-react`, `thinking-orbs` |
| **Voice / Video** | `@ricky0123/vad-web` (Silero VAD), Web Audio API, `simli-client` (WebRTC) |
| **Deployment** | Render (Backend), Vercel (Frontend), GitHub Actions (Keep-Alive) |

---

## API & WebSocket Protocol

### HTTP Endpoints (`backend/main.py`)
- `GET /health` — Health check (`{"status": "ok"}`) used by Render and GitHub Actions keep-alive.
- `GET /api/voices` — Returns curated voice presets and supported language options.
- `POST /api/simli-token` — Mints a Simli WebRTC `session_token` and `ice_servers` using server-side API keys.
- `POST /api/chat` — REST fallback for text chat (`{ content, session_id }`).

### WebSocket (`/ws?session_id=<id>`)
- **Client → Server (JSON)**: `mode`, `call_start`, `settings` (`voice_id`, `language`, `user_name`, `user_bio`), `text`, `interrupt`, `clear`.
- **Client → Server (Binary)**: 16 kHz mono WAV audio clip from Silero VAD.
- **Server → Client (JSON)**: `status` (`connecting` | `listening` | `composing` | `shaping` | `breathing` | `idle`), `text_delta`, `text_done`, `turn_done`.
- **Server → Client (Binary)**: Raw 16 kHz `pcm_s16le` audio chunks.

---

## Project Structure

```text
Aarvi/
├── .github/workflows/
│   └── keep-alive.yml          # Pings Render /health every 14 mins
├── backend/
│   ├── main.py                 # FastAPI app, CORS, REST routes & /ws handler
│   ├── perception.py           # PCM acoustic prosody, STT & background Gemini emotion
│   ├── llm.py                  # Persona prompt, header parser, ClauseChunker & LLM clients
│   ├── tts.py                  # Cartesia sonic-3.6 WebSocket client & Edge-TTS fallback
│   ├── requirements.txt
│   ├── render.yaml             # Render Web Service config
│   └── .env.example
└── frontend/
    ├── public/vad/             # Silero ONNX models & VAD worklet (copied via script)
    ├── scripts/copy-vad-assets.mjs
    ├── src/
    │   ├── hooks/useAarviSession.ts  # WS, VAD, Simli WebRTC, audio & chat state
    │   ├── lib/audioPlayer.ts        # Gapless 16kHz Web Audio PCM player
    │   ├── components/
    │   │   ├── ChatView.tsx          # Dark IG DM chat thread & composer
    │   │   ├── DesktopSidebar.tsx    # Thread list & user profile footer
    │   │   ├── DetailsPanel.tsx      # Voice preset, language & profile drawer
    │   │   ├── VoiceCallOverlay.tsx  # Fullscreen ThinkingOrb voice call UI
    │   │   ├── VideoCallOverlay.tsx  # Fullscreen Simli WebRTC video call UI
    │   │   ├── ProfileModal.tsx      # Local user profile & photo editor
    │   │   ├── PhotoViewerModal.tsx  # Avatar lightbox
    │   │   └── AarviAvatar.tsx
    │   ├── App.tsx
    │   └── types.ts
    ├── vercel.json             # Vite SPA rewrite config
    └── .env.example
```

---

## Local Development

### 1. Backend
```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate  |  macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
# Fill in GROQ_API_KEY, GEMINI_API_KEY, CARTESIA_API_KEY, CARTESIA_VOICE_ID, SIMLI_API_KEY, SIMLI_FACE_ID
# Tip: set TTS_MODE=edge for free local voice testing without Cartesia credits
uvicorn main:app --reload --port 8000
```

### 2. Frontend
```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```

Open `http://localhost:5173`. In local dev without `frontend/.env`, the frontend defaults to `http://localhost:8000` and `ws://localhost:8000/ws`.

---

## Production Deployment

1. **Render (Backend)**: Deploy from `backend/` using [`backend/render.yaml`](backend/render.yaml), configure all API keys from `backend/.env.example`, and set `ALLOWED_ORIGINS` to your Vercel domain.
2. **Vercel (Frontend)**: Deploy from `frontend/` using [`frontend/vercel.json`](frontend/vercel.json), setting `VITE_BACKEND_URL` (`https://<render-app>.onrender.com`) and `VITE_WS_URL` (`wss://<render-app>.onrender.com/ws`).
3. **Keep-Alive**: Add `RENDER_HEALTH_URL` (`https://<render-app>.onrender.com/health`) to GitHub Repository Secrets so `.github/workflows/keep-alive.yml` prevents Render free-tier spin-downs.
