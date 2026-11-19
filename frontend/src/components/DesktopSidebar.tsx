import { Pencil, User } from "lucide-react";
import type { ChatMessage, UserProfile } from "../types";
import { AarviAvatar } from "./AarviAvatar";

interface DesktopSidebarProps {
  lastMessage?: ChatMessage;
  isTyping: boolean;
  userProfile: UserProfile;
  onEditProfile: () => void;
  onViewUserPhoto: () => void;
}

export function DesktopSidebar({
  lastMessage,
  isTyping,
  userProfile,
  onEditProfile,
  onViewUserPhoto,
}: DesktopSidebarProps) {
  const preview = isTyping
    ? "typing..."
    : lastMessage
      ? lastMessage.kind === "call"
        ? `${lastMessage.content}${
            lastMessage.durationSeconds
              ? ` · ${lastMessage.durationSeconds}s`
              : ""
          }`
        : lastMessage.content
      : "Active now";

  return (
    <aside className="hidden h-[100dvh] w-[300px] shrink-0 flex-col border-r border-[#262626] bg-black md:flex">
      <header className="flex h-16 shrink-0 items-center px-5">
        <h1 className="text-base font-semibold tracking-tight text-[#F5F5F5]">
          Messages
        </h1>
      </header>

      <div className="flex-1 overflow-y-auto px-2">
        <div className="flex items-center gap-3 rounded-xl bg-[#121212] px-3 py-2.5">
          <AarviAvatar size={56} online />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[15px] font-semibold text-[#F5F5F5]">
                Aarvi
              </span>
              <span className="h-2 w-2 shrink-0 rounded-full bg-[#1ED760]" />
            </div>
            <p className="mt-0.5 truncate text-[12px] text-[#A8A8A8]">
              {preview}
            </p>
          </div>
        </div>
      </div>

      {/* Bottom Personal Profile Bar (PC) */}
      <div className="flex shrink-0 items-center justify-between gap-3 border-t border-[#262626] px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={userProfile.photoUrl ? onViewUserPhoto : onEditProfile}
            aria-label="Your profile photo"
            className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#262626] text-[#A8A8A8] transition hover:opacity-90"
          >
            {userProfile.photoUrl ? (
              <img
                src={userProfile.photoUrl}
                alt={userProfile.name || "You"}
                className="h-full w-full object-cover"
              />
            ) : (
              <User className="h-4 w-4" strokeWidth={1.75} />
            )}
          </button>

          <div className="min-w-0">
            <div className="truncate text-[14px] font-semibold text-[#F5F5F5]">
              {userProfile.name.trim() || "Your profile"}
            </div>
            <div className="truncate text-[12px] text-[#A8A8A8]">
              {userProfile.bio.trim() || "Add name & details"}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onEditProfile}
          aria-label="Edit your profile"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#A8A8A8] transition hover:bg-[#262626] hover:text-[#F5F5F5]"
        >
          <Pencil className="h-4 w-4" strokeWidth={1.75} />
        </button>
      </div>
    </aside>
  );
}
