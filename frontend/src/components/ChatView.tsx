import { useEffect, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import { Info, Mic, Phone, Smile, Video } from "lucide-react";
import { ThinkingOrb } from "thinking-orbs";
import type { ChatMessage } from "../types";
import { AarviAvatar } from "./AarviAvatar";

interface ChatViewProps {
  messages: ChatMessage[];
  isTyping: boolean;
  showDetails: boolean;
  onToggleDetails: () => void;
  onSendText: (text: string) => void;
  onStartVoiceCall: () => void;
  onStartVideoCall: () => void;
}

const QUICK_STARTERS = [
  "Hey, kya scene hai?",
  "Aaj bahut thak gaya yaar",
  "Free hai kya?",
];

function formatCallDuration(totalSeconds = 0): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  if (mins === 0) return `${secs}s`;
  return `${mins}m ${secs.toString().padStart(2, "0")}s`;
}

function formatMessageTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
}

export function ChatView({
  messages,
  isTyping,
  showDetails,
  onToggleDetails,
  onSendText,
  onStartVoiceCall,
  onStartVideoCall,
}: ChatViewProps) {
  const [input, setInput] = useState("");
  const [showStarters, setShowStarters] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isTyping]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
  }, [input]);

  const submitMessage = () => {
    const trimmed = input.trim();
    if (!trimmed) return;
    onSendText(trimmed);
    setInput("");
    setShowStarters(false);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    submitMessage();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== "Enter") return;
    const isTouchDevice =
      typeof window !== "undefined" &&
      window.matchMedia("(pointer: coarse)").matches;
    if (isTouchDevice || e.shiftKey) {
      // Allow newline on Shift+Enter (PC) or mobile keyboard Enter
      return;
    }
    e.preventDefault();
    submitMessage();
  };

  return (
    <div className="flex h-[100dvh] w-full flex-col bg-black text-[#F5F5F5]">
      {/* Instagram DM Header */}
      <header className="flex h-16 shrink-0 items-center justify-between border-b border-[#262626] bg-black px-4">
        <button
          type="button"
          onClick={onToggleDetails}
          className="flex items-center gap-3 text-left transition opacity-95 hover:opacity-100"
        >
          <AarviAvatar size={36} online />
          <div className="flex flex-col">
            <span className="text-[15px] font-semibold leading-tight text-[#F5F5F5]">
              Aarvi
            </span>
            <span className="text-[12px] leading-tight text-[#A8A8A8]">
              {isTyping ? "typing..." : "aarvi.21"}
            </span>
          </div>
        </button>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onStartVoiceCall}
            aria-label="Start voice call"
            className="flex h-9 w-9 items-center justify-center rounded-full text-[#F5F5F5] transition hover:bg-[#262626]"
          >
            <Phone className="h-[22px] w-[22px]" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            onClick={onStartVideoCall}
            aria-label="Start video call"
            className="flex h-9 w-9 items-center justify-center rounded-full text-[#F5F5F5] transition hover:bg-[#262626]"
          >
            <Video className="h-[22px] w-[22px]" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            onClick={onToggleDetails}
            aria-label="Details"
            className={`flex h-9 w-9 items-center justify-center rounded-full text-[#F5F5F5] transition hover:bg-[#262626] ${
              showDetails ? "bg-[#262626]" : ""
            }`}
          >
            <Info className="h-[22px] w-[22px]" strokeWidth={1.75} />
          </button>
        </div>
      </header>

      {/* Message List */}
      <main className="no-scrollbar flex-1 overflow-y-auto px-4 py-4">
        <div className="mx-auto flex w-full max-w-3xl flex-col">
          <div className="my-3 flex justify-center">
            <span className="text-[12px] text-[#A8A8A8]">
              Today, {formatMessageTime(messages[0]?.timestamp ?? Date.now())}
            </span>
          </div>

          {messages.map((msg, idx) => {
            if (msg.kind === "call") {
              const isVideo = msg.callType === "video";
              return (
                <div key={msg.id} className="my-3 flex justify-center">
                  <button
                    type="button"
                    onClick={isVideo ? onStartVideoCall : onStartVoiceCall}
                    className="inline-flex items-center gap-2 rounded-full border border-[#262626] bg-[#121212] px-3.5 py-1.5 text-[12px] text-[#A8A8A8] transition hover:border-[#363636] hover:text-[#F5F5F5]"
                  >
                    {isVideo ? (
                      <Video className="h-3.5 w-3.5" strokeWidth={1.75} />
                    ) : (
                      <Phone className="h-3.5 w-3.5" strokeWidth={1.75} />
                    )}
                    <span>
                      {msg.content}
                      {msg.durationSeconds && msg.durationSeconds > 0
                        ? ` · ${formatCallDuration(msg.durationSeconds)}`
                        : " · Ended"}
                    </span>
                  </button>
                </div>
              );
            }

            const isUser = msg.role === "user";
            const prevMsg = messages[idx - 1];
            const nextMsg = messages[idx + 1];

            const sameAsPrev =
              Boolean(prevMsg) &&
              prevMsg.kind === "text" &&
              prevMsg.role === msg.role;
            const sameAsNext =
              Boolean(nextMsg) &&
              nextMsg.kind === "text" &&
              nextMsg.role === msg.role;

            const isLastInGroup = !sameAsNext;

            // Stacked bubble corners matching Instagram Web DM
            let cornerClasses = "rounded-[22px]";
            if (isUser) {
              if (sameAsPrev && sameAsNext) {
                cornerClasses =
                  "rounded-[22px] rounded-tr-[4px] rounded-br-[4px]";
              } else if (sameAsPrev) {
                cornerClasses = "rounded-[22px] rounded-tr-[4px]";
              } else if (sameAsNext) {
                cornerClasses = "rounded-[22px] rounded-br-[4px]";
              }
            } else {
              if (sameAsPrev && sameAsNext) {
                cornerClasses =
                  "rounded-[22px] rounded-tl-[4px] rounded-bl-[4px]";
              } else if (sameAsPrev) {
                cornerClasses = "rounded-[22px] rounded-tl-[4px]";
              } else if (sameAsNext) {
                cornerClasses = "rounded-[22px] rounded-bl-[4px]";
              }
            }

            return (
              <div
                key={msg.id}
                className={`flex items-end gap-2 ${
                  isUser ? "justify-end" : "justify-start"
                } ${sameAsNext ? "mb-[2px]" : "mb-3"}`}
              >
                {!isUser && (
                  <div className="w-7 shrink-0">
                    {isLastInGroup && <AarviAvatar size={28} />}
                  </div>
                )}

                <div
                  className={`max-w-[75%] whitespace-pre-wrap break-words px-3.5 py-2 text-[15px] leading-[1.35] sm:max-w-[65%] ${cornerClasses} ${
                    isUser
                      ? "bg-[#4A5DF9] text-white"
                      : "bg-[#262626] text-[#F5F5F5]"
                  }`}
                >
                  {msg.content}
                </div>
              </div>
            );
          })}

          {isTyping && (
            <div className="mb-3 flex items-end justify-start gap-2">
              <div className="w-7 shrink-0">
                <AarviAvatar size={28} />
              </div>
              <div className="flex items-center justify-center rounded-[22px] bg-[#262626] px-3.5 py-2.5">
                <ThinkingOrb state="composing" size={20} theme="dark" />
              </div>
            </div>
          )}

          <div ref={endRef} />
        </div>
      </main>

      {/* Quick Starters */}
      {showStarters && (
        <div className="mx-auto flex w-full max-w-3xl flex-wrap gap-2 px-4 pb-2">
          {QUICK_STARTERS.map((starter) => (
            <button
              key={starter}
              type="button"
              onClick={() => {
                onSendText(starter);
                setShowStarters(false);
              }}
              className="rounded-full border border-[#262626] bg-[#121212] px-3 py-1.5 text-[12px] text-[#F5F5F5] transition hover:bg-[#262626]"
            >
              {starter}
            </button>
          ))}
        </div>
      )}

      {/* Instagram DM Bottom Input Pill */}
      <footer className="shrink-0 bg-black px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
        <form
          onSubmit={handleSubmit}
          className="mx-auto flex min-h-11 w-full max-w-3xl items-end gap-2 rounded-[22px] border border-[#363636] bg-black px-3 py-1.5"
        >
          <button
            type="button"
            onClick={() => setShowStarters((prev) => !prev)}
            aria-label="Quick message starters"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#F5F5F5] transition hover:bg-[#262626]"
          >
            <Smile className="h-[22px] w-[22px]" strokeWidth={1.75} />
          </button>

          <textarea
            ref={textareaRef}
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Message..."
            className="no-scrollbar max-h-28 flex-1 resize-none self-center bg-transparent py-1 text-[15px] leading-[1.35] text-[#F5F5F5] placeholder-[#A8A8A8] outline-none"
          />

          {input.trim() ? (
            <button
              type="submit"
              className="flex h-8 shrink-0 items-center px-2 text-[15px] font-semibold text-[#0095F6] transition hover:text-white"
            >
              Send
            </button>
          ) : (
            <button
              type="button"
              onClick={onStartVoiceCall}
              aria-label="Start voice call"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#F5F5F5] transition hover:bg-[#262626]"
            >
              <Mic className="h-[22px] w-[22px]" strokeWidth={1.75} />
            </button>
          )}
        </form>
      </footer>
    </div>
  );
}
