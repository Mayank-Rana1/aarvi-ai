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
  const mins = Math.floor(totalSeconds / 60).toString().padStart(2, "0");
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
  return (
    <div className="fixed inset-0 z-50 flex h-screen w-full flex-col items-center justify-between bg-black/90 px-6 py-12 backdrop-blur-2xl">
      <div className="flex flex-col items-center gap-1.5">
        <h2 className="text-2xl font-semibold text-white">Aarvi</h2>
        <span className="text-sm text-zinc-400">
          {callStatus === "calling" ? "Calling..." : formatTimer(callSeconds)}
        </span>
      </div>
      <div style={{ transform: "scale(2.2)" }}>
        <ThinkingOrb state={callStatus === "calling" ? "connecting" : orbState} size={64} theme="dark" />
      </div>
      <div className="flex items-center gap-6">
        <button type="button" onClick={onToggleMute} className="flex h-14 w-14 items-center justify-center rounded-full bg-zinc-900 text-white">
          {isMuted ? <MicOff className="h-6 w-6" /> : <Mic className="h-6 w-6" />}
        </button>
        <button type="button" onClick={onSwitchToVideo} className="flex h-14 w-14 items-center justify-center rounded-full bg-zinc-900 text-white">
          <Video className="h-6 w-6" />
        </button>
        <button type="button" onClick={onEndCall} className="flex h-14 w-14 items-center justify-center rounded-full bg-red-500 text-white">
          <PhoneOff className="h-6 w-6" />
        </button>
      </div>
    </div>
  );
}
