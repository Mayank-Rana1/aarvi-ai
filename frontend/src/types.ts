import type { OrbState } from "thinking-orbs";

export type CallMode = "chat" | "voice" | "video";
export type CallStatus = "idle" | "calling" | "connected";

export interface ChatMessage {
  id: string;
  kind: "text" | "call";
  role: "user" | "assistant" | "system";
  content: string;
  callType?: "voice" | "video";
  durationSeconds?: number;
  timestamp: number;
}

export interface VoicePreset {
  id: string;
  name: string;
  tag: string;
}

export interface LanguageOption {
  id: string;
  label: string;
}

export interface UserProfile {
  name: string;
  bio: string;
  photoUrl: string;
}

export type { OrbState };
