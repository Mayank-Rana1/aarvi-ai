import { useState } from "react";
import { ChatView } from "./components/ChatView";
import type { ChatMessage } from "./types";

export function App() {
  const [messages, setMessages] = useState<ChatMessage[]>([
    { id: "welcome", kind: "text", role: "assistant", content: "Hey! Kaise ho?", timestamp: Date.now() },
  ]);
  const [isTyping, setIsTyping] = useState(false);

  const handleSend = (text: string) => {
    setMessages((prev) => [...prev, { id: String(Date.now()), kind: "text", role: "user", content: text, timestamp: Date.now() }]);
    setIsTyping(false);
  };

  return (
    <div className="h-[100dvh] bg-black text-white">
      <ChatView messages={messages} isTyping={isTyping} onSendText={handleSend} />
    </div>
  );
}
