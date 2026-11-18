import { useState } from "react";
import type { ChatMessage } from "../types";
import { AarviAvatar } from "./AarviAvatar";

interface ChatViewProps {
  messages: ChatMessage[];
  isTyping: boolean;
  onSendText: (text: string) => void;
}

export function ChatView({ messages, isTyping, onSendText }: ChatViewProps) {
  const [draft, setDraft] = useState("");
  return (
    <div className="flex h-full flex-col bg-black text-zinc-100">
      <header className="flex items-center gap-3 border-b border-zinc-900 px-4 py-3">
        <AarviAvatar size={36} />
        <span className="text-sm font-semibold">Aarvi</span>
      </header>
      <div className="flex-1 space-y-2 overflow-y-auto p-4">
        {messages.map((m) => (
          <div key={m.id} className={m.role === "user" ? "text-right" : "text-left"}>
            <span className="inline-block rounded-2xl bg-zinc-900 px-3.5 py-2 text-sm">{m.content}</span>
          </div>
        ))}
        {isTyping && <div className="text-xs text-zinc-500">typing...</div>}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (draft.trim()) {
            onSendText(draft);
            setDraft("");
          }
        }}
        className="flex gap-2 border-t border-zinc-900 p-3"
      >
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Message..."
          className="flex-1 rounded-full bg-zinc-900 px-4 py-2 text-sm outline-none"
        />
      </form>
    </div>
  );
}
