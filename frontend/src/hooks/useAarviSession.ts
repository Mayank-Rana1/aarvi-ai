import { useCallback, useEffect, useRef, useState } from "react";
import { MicVAD, utils } from "@ricky0123/vad-web";
import { LogLevel, SimliClient } from "simli-client";
import { PcmStreamPlayer } from "../lib/audioPlayer";
import type {
  CallMode,
  CallStatus,
  ChatMessage,
  LanguageOption,
  OrbState,
  UserProfile,
  VoicePreset,
} from "../types";

const PROFILE_STORAGE_KEY = "aarvi_user_profile";

function loadInitialProfile(): UserProfile {
  try {
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<UserProfile>;
      return {
        name: typeof parsed.name === "string" ? parsed.name : "",
        bio: typeof parsed.bio === "string" ? parsed.bio : "",
        photoUrl: typeof parsed.photoUrl === "string" ? parsed.photoUrl : "",
      };
    }
  } catch {
    // Ignore storage errors
  }
  return { name: "", bio: "", photoUrl: "" };
}

const API_BASE =
  (import.meta.env.VITE_BACKEND_URL as string | undefined)?.replace(/\/+$/, "") ||
  (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/+$/, "") ||
  "http://localhost:8000";

function getWsUrl(sessionId: string): string {
  const explicit = (import.meta.env.VITE_WS_URL as string | undefined)?.replace(/\/+$/, "");
  if (explicit) {
    return `${explicit}?session_id=${encodeURIComponent(sessionId)}`;
  }
  const wsBase = API_BASE.replace(/^http/i, "ws");
  const wsUrl = wsBase ? `${wsBase}/ws` : "ws://localhost:8000/ws";
  return `${wsUrl}?session_id=${encodeURIComponent(sessionId)}`;
}

function makeId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Split only longer multi-thought replies into natural DM bubbles; keep short replies together. */
function splitIntoChatBubbles(text: string): string[] {
  const normalized = text.trim();
  if (!normalized) return [];
  // Keep short and medium single-thought messages in one bubble
  if (normalized.length < 72) return [normalized];

  const parts = normalized
    .split(/(?<=[.!?])\s+(?=[A-Za-z0-9\u0900-\u097F"'])/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length <= 1) return [normalized];

  // Merge small fragments so each split bubble feels intentional
  const merged: string[] = [];
  for (const part of parts) {
    if (merged.length > 0 && (part.length < 18 || merged[merged.length - 1].length < 18)) {
      merged[merged.length - 1] = `${merged[merged.length - 1]} ${part}`;
    } else {
      merged.push(part);
    }
  }
  if (merged.length <= 1) return [normalized];
  return merged.slice(0, 3);
}

const INITIAL_MESSAGES: ChatMessage[] = [
  {
    id: "welcome",
    kind: "text",
    role: "assistant",
    content: "Hey! Kaise ho? Text karo ya call lagao, I'm right here.",
    timestamp: Date.now(),
  },
];

export function useAarviSession() {
  const [sessionId] = useState(() => makeId());
  const [messages, setMessages] = useState<ChatMessage[]>(INITIAL_MESSAGES);
  const [callMode, setCallMode] = useState<CallMode>("chat");
  const [callStatus, setCallStatus] = useState<CallStatus>("idle");
  const [isTyping, setIsTyping] = useState(false);
  const [orbState, setOrbState] = useState<OrbState>("connecting");
  const [isMuted, setIsMuted] = useState(false);
  const [isSimliReady, setIsSimliReady] = useState(false);
  const [callSeconds, setCallSeconds] = useState(0);
  const [autoGreet, setAutoGreet] = useState(true);
  const [voices, setVoices] = useState<VoicePreset[]>([]);
  const [languages, setLanguages] = useState<LanguageOption[]>([
    { id: "auto", label: "Auto" },
  ]);
  const [selectedVoiceId, setSelectedVoiceId] = useState("");
  const [selectedLanguage, setSelectedLanguage] = useState("auto");
  const [userProfile, setUserProfile] = useState<UserProfile>(loadInitialProfile);

  const wsRef = useRef<WebSocket | null>(null);
  const selectedVoiceIdRef = useRef("");
  const selectedLanguageRef = useRef("auto");
  const userProfileRef = useRef<UserProfile>(userProfile);
  const ignoreAudioRef = useRef(false);
  const callModeRef = useRef<CallMode>("chat");
  const callStatusRef = useRef<CallStatus>("idle");
  const callSecondsRef = useRef(0);
  const autoGreetRef = useRef(true);
  const isMutedRef = useRef(false);
  const textSentAtRef = useRef<number>(0);
  const deliverTokenRef = useRef<number>(0);
  const vadRef = useRef<MicVAD | null>(null);
  const audioPlayerRef = useRef<PcmStreamPlayer>(new PcmStreamPlayer());
  const simliClientRef = useRef<SimliClient | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    callModeRef.current = callMode;
  }, [callMode]);

  useEffect(() => {
    callStatusRef.current = callStatus;
  }, [callStatus]);

  useEffect(() => {
    callSecondsRef.current = callSeconds;
  }, [callSeconds]);

  useEffect(() => {
    autoGreetRef.current = autoGreet;
  }, [autoGreet]);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  useEffect(() => {
    selectedVoiceIdRef.current = selectedVoiceId;
  }, [selectedVoiceId]);

  useEffect(() => {
    selectedLanguageRef.current = selectedLanguage;
  }, [selectedLanguage]);

  useEffect(() => {
    userProfileRef.current = userProfile;
  }, [userProfile]);

  // Fetch curated voice presets & language options
  useEffect(() => {
    void fetch(`${API_BASE}/api/voices`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { voices?: VoicePreset[]; languages?: LanguageOption[] } | null) => {
        if (!data) return;
        if (data.voices && data.voices.length > 0) {
          setVoices(data.voices);
          setSelectedVoiceId((prev) => prev || data.voices![0].id);
        }
        if (data.languages && data.languages.length > 0) {
          setLanguages(data.languages);
        }
      })
      .catch(() => {});
  }, []);

  // Live call duration timer starts only once connected
  useEffect(() => {
    if (callMode === "chat" || callStatus !== "connected") {
      if (callMode === "chat") setCallSeconds(0);
      return;
    }
    const timer = window.setInterval(() => {
      setCallSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [callMode, callStatus]);

  const deliverNaturalReply = useCallback(async (fullText: string) => {
    const parts = splitIntoChatBubbles(fullText);
    if (parts.length === 0) {
      setIsTyping(false);
      return;
    }

    const token = ++deliverTokenRef.current;
    const elapsedSinceSend = Date.now() - textSentAtRef.current;

    for (let i = 0; i < parts.length; i++) {
      if (deliverTokenRef.current !== token) return;
      const part = parts[i];
      if (i === 0) {
        const targetMs = Math.min(2400, Math.max(900, 500 + part.length * 28));
        const waitMs = Math.max(0, targetMs - elapsedSinceSend);
        if (waitMs > 0) {
          setIsTyping(true);
          await new Promise((r) => setTimeout(r, waitMs));
          if (deliverTokenRef.current !== token) return;
        }
      } else {
        // Pause briefly after previous bubble, then type at natural human speed
        setIsTyping(false);
        await new Promise((r) => setTimeout(r, 320));
        if (deliverTokenRef.current !== token) return;
        setIsTyping(true);
        const typeMs = Math.min(2600, Math.max(1100, 600 + part.length * 32));
        await new Promise((r) => setTimeout(r, typeMs));
        if (deliverTokenRef.current !== token) return;
      }

      setMessages((prev) => [
        ...prev,
        {
          id: makeId(),
          kind: "text",
          role: "assistant",
          content: part,
          timestamp: Date.now(),
        },
      ]);
    }
    if (deliverTokenRef.current === token) {
      setIsTyping(false);
    }
  }, []);

  // Persistent WebSocket connection
  useEffect(() => {
    let closedByUnmount = false;
    let reconnectTimer: number | null = null;

    const connect = () => {
      const ws = new WebSocket(getWsUrl(sessionId));
      ws.binaryType = "arraybuffer";
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(JSON.stringify({ type: "mode", mode: callModeRef.current }));
        ws.send(
          JSON.stringify({
            type: "settings",
            voice_id: selectedVoiceIdRef.current || undefined,
            language: selectedLanguageRef.current,
            user_name: userProfileRef.current.name,
            user_bio: userProfileRef.current.bio,
          })
        );
      };

      ws.onmessage = (event) => {
        if (event.data instanceof ArrayBuffer) {
          if (ignoreAudioRef.current) return;
          const chunk = new Uint8Array(event.data);
          if (callModeRef.current === "voice") {
            audioPlayerRef.current.enqueuePcm(chunk);
          } else if (callModeRef.current === "video") {
            simliClientRef.current?.sendAudioData(chunk);
          }
          return;
        }

        if (typeof event.data !== "string") return;
        let payload: Record<string, unknown>;
        try {
          payload = JSON.parse(event.data);
        } catch {
          return;
        }

        const type = payload.type;
        if (type === "status") {
          const status = payload.status as string;
          if (status === "shaping") {
            ignoreAudioRef.current = false;
          }
          if (
            status === "connecting" ||
            status === "listening" ||
            status === "composing" ||
            status === "shaping" ||
            status === "breathing"
          ) {
            setOrbState(status);
          }
        } else if (type === "text_done") {
          const content = String(payload.content || "").trim();
          if (content) {
            void deliverNaturalReply(content);
          } else {
            setIsTyping(false);
          }
        }
      };

      ws.onclose = () => {
        if (!closedByUnmount) {
          reconnectTimer = window.setTimeout(connect, 1500);
        }
      };
    };

    connect();

    return () => {
      closedByUnmount = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [sessionId]);

  const waitForWsOpen = useCallback(async (timeoutMs = 5000): Promise<boolean> => {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (wsRef.current?.readyState === WebSocket.OPEN) return true;
      await new Promise((r) => setTimeout(r, 100));
    }
    return wsRef.current?.readyState === WebSocket.OPEN;
  }, []);

  const stopVad = useCallback(async () => {
    if (vadRef.current) {
      try {
        await vadRef.current.destroy();
      } catch {
        // Ignore teardown errors
      }
      vadRef.current = null;
    }
  }, []);

  const ensureVadStarted = useCallback(async () => {
    if (vadRef.current) {
      if (!isMutedRef.current) {
        await vadRef.current.start();
      }
      return;
    }

    const vad = await MicVAD.new({
      positiveSpeechThreshold: 0.78,
      redemptionMs: 1100,
      minSpeechMs: 420,
      baseAssetPath: "/vad/",
      onnxWASMBasePath: "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/",
      startOnLoad: false,
      onSpeechRealStart: () => {
        if (callStatusRef.current !== "connected") return;
        ignoreAudioRef.current = true;
        if (callModeRef.current === "voice") {
          audioPlayerRef.current.stopAll();
        } else if (callModeRef.current === "video") {
          simliClientRef.current?.ClearBuffer();
        }
        if (wsRef.current?.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: "interrupt" }));
        }
        setOrbState("listening");
      },
      onSpeechEnd: (audio: Float32Array) => {
        if (
          callModeRef.current === "chat" ||
          callStatusRef.current !== "connected" ||
          isMutedRef.current
        ) {
          return;
        }
        const wavBuffer = utils.encodeWAV(audio, 1, 16000, 1, 16);
        if (wsRef.current?.readyState === WebSocket.OPEN) {
          wsRef.current.send(wavBuffer);
        }
      },
    });

    vadRef.current = vad;
    if (!isMutedRef.current) {
      await vad.start();
    }
  }, []);

  const stopSimli = useCallback(async () => {
    if (simliClientRef.current) {
      try {
        await simliClientRef.current.stop();
      } catch {
        // Ignore teardown errors
      }
      simliClientRef.current = null;
    }
    setIsSimliReady(false);
  }, []);

  const sendMode = useCallback((mode: CallMode) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "mode", mode }));
    }
  }, []);

  const triggerCallGreeting = useCallback((mode: "voice" | "video") => {
    if (!autoGreetRef.current) return;
    ignoreAudioRef.current = false;
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "call_start", mode }));
    }
  }, []);

  const startSimli = useCallback(async () => {
    await stopSimli();
    setIsSimliReady(false);
    setOrbState("connecting");

    const resp = await fetch(`${API_BASE}/api/simli-token`, {
      method: "POST",
    });
    if (!resp.ok) {
      throw new Error("Simli token request failed");
    }
    const data = (await resp.json()) as {
      session_token: string;
      ice_servers: RTCIceServer[];
    };

    if (!videoRef.current || !audioRef.current) return;

    const client = new SimliClient(
      data.session_token,
      videoRef.current,
      audioRef.current,
      data.ice_servers,
      LogLevel.ERROR
    );

    client.on("start", () => {
      setIsSimliReady(true);
      setCallStatus("connected");
      setOrbState("breathing");
      if (callModeRef.current === "video") {
        triggerCallGreeting("video");
      }
    });

    client.on("stop", () => {
      setIsSimliReady(false);
    });

    simliClientRef.current = client;
    await client.start();
  }, [stopSimli, triggerCallGreeting]);

  const startVoiceCall = useCallback(async () => {
    await stopSimli();
    audioPlayerRef.current.warmUp();
    ignoreAudioRef.current = false;
    setIsMuted(false);
    setCallSeconds(0);
    setOrbState("connecting");
    setCallStatus("calling");
    setCallMode("voice");
    sendMode("voice");

    try {
      await Promise.all([ensureVadStarted(), waitForWsOpen()]);
      if (callModeRef.current !== "voice") return;
      setCallStatus("connected");
      setOrbState("breathing");
      triggerCallGreeting("voice");
    } catch {
      if (callModeRef.current === "voice") {
        setCallStatus("connected");
        setOrbState("breathing");
      }
    }
  }, [ensureVadStarted, sendMode, stopSimli, triggerCallGreeting, waitForWsOpen]);

  const startVideoCall = useCallback(async () => {
    audioPlayerRef.current.stopAll();
    ignoreAudioRef.current = false;
    setIsMuted(false);
    setCallSeconds(0);
    setOrbState("connecting");
    setCallStatus("calling");
    setCallMode("video");
    sendMode("video");

    try {
      await Promise.all([ensureVadStarted(), waitForWsOpen()]);
      await new Promise((r) => requestAnimationFrame(() => r(undefined)));
      await startSimli();
    } catch {
      if (callModeRef.current === "video") {
        setCallStatus("connected");
        setOrbState("breathing");
      }
    }
  }, [ensureVadStarted, sendMode, startSimli, waitForWsOpen]);

  const endCall = useCallback(async () => {
    const endedMode = callModeRef.current;
    const endedDuration = callSecondsRef.current;

    ignoreAudioRef.current = true;
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "interrupt" }));
    }
    audioPlayerRef.current.stopAll();
    await stopSimli();
    await stopVad();
    setIsMuted(false);
    setCallStatus("idle");
    setCallMode("chat");
    sendMode("chat");

    if (endedMode === "voice" || endedMode === "video") {
      setMessages((prev) => [
        ...prev,
        {
          id: makeId(),
          kind: "call",
          role: "system",
          content: endedMode === "video" ? "Video call" : "Audio call",
          callType: endedMode,
          durationSeconds: endedDuration,
          timestamp: Date.now(),
        },
      ]);
    }
  }, [sendMode, stopSimli, stopVad]);

  const toggleMute = useCallback(async () => {
    const nextMuted = !isMutedRef.current;
    setIsMuted(nextMuted);
    if (vadRef.current) {
      if (nextMuted) {
        await vadRef.current.pause();
      } else {
        await vadRef.current.start();
      }
    }
  }, []);

  const selectVoice = useCallback((voiceId: string) => {
    setSelectedVoiceId(voiceId);
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({ type: "settings", voice_id: voiceId })
      );
    }
  }, []);

  const selectLanguage = useCallback((language: string) => {
    setSelectedLanguage(language);
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "settings", language }));
    }
  }, []);

  const updateUserProfile = useCallback((next: UserProfile) => {
    setUserProfile(next);
    try {
      localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: "settings",
          user_name: next.name,
          user_bio: next.bio,
        })
      );
    }
  }, []);

  const clearChat = useCallback(() => {
    deliverTokenRef.current++;
    setMessages([
      {
        id: makeId(),
        kind: "text",
        role: "assistant",
        content: "Hey! Fresh start. Kya haal hai?",
        timestamp: Date.now(),
      },
    ]);
    setIsTyping(false);
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "clear" }));
    }
  }, []);

  const sendTextMessage = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;

      deliverTokenRef.current++;
      textSentAtRef.current = Date.now();
      setMessages((prev) => [
        ...prev,
        {
          id: makeId(),
          kind: "text",
          role: "user",
          content: trimmed,
          timestamp: Date.now(),
        },
      ]);
      setIsTyping(true);

      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: "text", content: trimmed }));
      } else {
        void fetch(`${API_BASE}/api/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content: trimmed, session_id: sessionId }),
        })
          .then((r) => r.json())
          .then((data: { reply?: string }) => {
            if (data.reply) {
              void deliverNaturalReply(data.reply);
            } else {
              setIsTyping(false);
            }
          })
          .catch(() => setIsTyping(false));
      }
    },
    [deliverNaturalReply, sessionId]
  );

  useEffect(() => {
    return () => {
      void stopSimli();
      void stopVad();
      void audioPlayerRef.current.dispose();
    };
  }, [stopSimli, stopVad]);

  return {
    messages,
    callMode,
    callStatus,
    isTyping,
    orbState,
    isMuted,
    isSimliReady,
    callSeconds,
    autoGreet,
    setAutoGreet,
    voices,
    languages,
    selectedVoiceId,
    selectedLanguage,
    selectVoice,
    selectLanguage,
    userProfile,
    updateUserProfile,
    videoRef,
    audioRef,
    sendTextMessage,
    startVoiceCall,
    startVideoCall,
    endCall,
    toggleMute,
    clearChat,
  };
}
