import type { RefObject } from "react";
import { Mic, MicOff, Phone, PhoneOff } from "lucide-react";
import { ThinkingOrb } from "thinking-orbs";
import type { CallStatus } from "../types";

interface VideoCallOverlayProps {
  videoRef: RefObject<HTMLVideoElement | null>;
  audioRef: RefObject<HTMLAudioElement | null>;
  isSimliReady: boolean;
  callStatus: CallStatus;
  callSeconds: number;
  isMuted: boolean;
  onToggleMute: () => void;
  onSwitchToVoice: () => void;
  onEndCall: () => void;
}

function formatTimer(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60)
    .toString()
    .padStart(2, "0");
  const secs = (totalSeconds % 60).toString().padStart(2, "0");
  return `${mins}:${secs}`;
}

export function VideoCallOverlay({
  videoRef,
  audioRef,
  isSimliReady,
  callStatus,
  callSeconds,
  isMuted,
  onToggleMute,
  onSwitchToVoice,
  onEndCall,
}: VideoCallOverlayProps) {
  const statusLabel =
    callStatus === "calling" || !isSimliReady
      ? "Calling..."
      : formatTimer(callSeconds);

  return (
    <div className="fixed inset-0 z-50 flex h-[100dvh] w-full items-center justify-center bg-black">
      <div className="relative h-full w-full overflow-hidden bg-black md:max-w-2xl md:rounded-3xl md:border md:border-zinc-800 md:h-[90dvh]">
        {/* Live Simli Avatar Video */}
        <video
          ref={videoRef}
          autoPlay
          playsInline
          className={`h-full w-full object-cover transition-opacity duration-500 ${
            isSimliReady ? "opacity-100" : "opacity-0"
          }`}
        />
        <audio ref={audioRef} autoPlay className="hidden" />

        {/* Calling / Connecting Frosted Backdrop */}
        <div
          className={`pointer-events-none absolute inset-0 flex items-center justify-center bg-black/85 backdrop-blur-xl transition-opacity duration-500 ${
            isSimliReady ? "opacity-0" : "opacity-100"
          }`}
        >
          <div style={{ transform: "scale(1.8)" }}>
            <ThinkingOrb state="connecting" size={64} theme="dark" />
          </div>
        </div>

        {/* Top Gradient & Call Info */}
        <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-col items-center gap-1 bg-gradient-to-b from-black/75 to-transparent pb-10 pt-[max(3rem,env(safe-area-inset-top))]">
          <h2 className="text-xl font-semibold tracking-tight text-white">
            Aarvi
          </h2>
          <span
            className={`text-xs ${
              callStatus === "calling" || !isSimliReady
                ? "animate-pulse text-zinc-200"
                : "font-mono text-zinc-300"
            }`}
          >
            {statusLabel}
          </span>
        </div>

        {/* Floating Translucent Bottom Controls */}
        <div className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-6 bg-gradient-to-t from-black/80 to-transparent pb-[max(2.25rem,env(safe-area-inset-bottom))] pt-10">
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={isMuted ? "Unmute microphone" : "Mute microphone"}
            className={`flex h-14 w-14 items-center justify-center rounded-full backdrop-blur-md transition active:scale-95 ${
              isMuted
                ? "bg-white text-zinc-900"
                : "bg-black/45 text-white ring-1 ring-white/20 hover:bg-black/65"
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
            onClick={onSwitchToVoice}
            aria-label="Switch to voice call"
            className="flex h-14 w-14 items-center justify-center rounded-full bg-black/45 text-white ring-1 ring-white/20 backdrop-blur-md transition hover:bg-black/65 active:scale-95"
          >
            <Phone className="h-6 w-6" />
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
    </div>
  );
}
