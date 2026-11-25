import { Mic, MicOff, PhoneOff, Video } from "lucide-react";
import { ThinkingOrb } from "thinking-orbs";
import type { CallStatus, OrbState } from "../types";

interface VoiceCallOverlayProps {
  orbState: OrbState;
  callStatus: CallStatus;
  callSeconds: number;
  isMuted: boolean;
  onToggleMute: () => void;
  onSwitchToVideo: () => void;
  onEndCall: () => void;
}

function formatTimer(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60)
    .toString()
    .padStart(2, "0");
  const secs = (totalSeconds % 60).toString().padStart(2, "0");
  return `${mins}:${secs}`;
}

export function VoiceCallOverlay({
  orbState,
  callStatus,
  callSeconds,
  isMuted,
  onToggleMute,
  onSwitchToVideo,
  onEndCall,
}: VoiceCallOverlayProps) {
  const statusLabel =
    callStatus === "calling" ? "Calling..." : formatTimer(callSeconds);

  return (
    <div className="fixed inset-0 z-50 flex h-[100dvh] w-full flex-col items-center justify-between bg-black/90 px-6 pb-[max(2.75rem,env(safe-area-inset-bottom))] pt-[max(3.75rem,env(safe-area-inset-top))] backdrop-blur-2xl">
      {/* Top: Companion Name & Calling / Live Timer */}
      <div className="flex flex-col items-center gap-1.5">
        <h2 className="text-2xl font-semibold tracking-tight text-white">
          Aarvi
        </h2>
        <span
          className={`text-sm ${
            callStatus === "calling"
              ? "animate-pulse text-zinc-300"
              : "font-mono text-zinc-400"
          }`}
        >
          {statusLabel}
        </span>
      </div>

      {/* Center: Hero ThinkingOrb */}
      <div className="flex items-center justify-center">
        <div style={{ transform: "scale(2.2)" }}>
          <ThinkingOrb
            state={callStatus === "calling" ? "connecting" : orbState}
            size={64}
            theme="dark"
          />
        </div>
      </div>

      {/* Bottom Controls */}
      <div className="flex items-center gap-6">
        <button
          type="button"
          onClick={onToggleMute}
          aria-label={isMuted ? "Unmute microphone" : "Mute microphone"}
          className={`flex h-14 w-14 items-center justify-center rounded-full transition active:scale-95 ${
            isMuted
              ? "bg-white text-zinc-900"
              : "bg-zinc-900 text-white ring-1 ring-white/10 hover:bg-zinc-800"
          }`}
        >
          {isMuted ? (
            <MicOff className="h-6 w-6" />
          ) : (
            <Mic className="h-6 w-6" />
          )}
        </button>

        <button
          type="button"
          onClick={onSwitchToVideo}
          aria-label="Switch to video call"
          className="flex h-14 w-14 items-center justify-center rounded-full bg-zinc-900 text-white ring-1 ring-white/10 transition hover:bg-zinc-800 active:scale-95"
        >
          <Video className="h-6 w-6" />
        </button>

        <button
          type="button"
          onClick={onEndCall}
          aria-label="End call"
          className="flex h-14 w-14 items-center justify-center rounded-full bg-red-500 text-white shadow-lg shadow-red-500/30 transition hover:bg-red-600 active:scale-95"
        >
          <PhoneOff className="h-6 w-6" />
        </button>
      </div>
    </div>
  );
}
