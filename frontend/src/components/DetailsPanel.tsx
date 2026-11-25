import { ArrowLeft, Pencil, User, X } from "lucide-react";
import type { LanguageOption, UserProfile, VoicePreset } from "../types";
import { AarviAvatar } from "./AarviAvatar";

interface DetailsPanelProps {
  voices: VoicePreset[];
  languages: LanguageOption[];
  selectedVoiceId: string;
  selectedLanguage: string;
  autoGreet: boolean;
  userProfile: UserProfile;
  onSelectVoice: (voiceId: string) => void;
  onSelectLanguage: (langId: string) => void;
  onToggleAutoGreet: () => void;
  onViewAarviPhoto: () => void;
  onEditUserProfile: () => void;
  onViewUserPhoto: () => void;
  onClearChat: () => void;
  onClose: () => void;
}

export function DetailsPanel({
  voices,
  languages,
  selectedVoiceId,
  selectedLanguage,
  autoGreet,
  userProfile,
  onSelectVoice,
  onSelectLanguage,
  onToggleAutoGreet,
  onViewAarviPhoto,
  onEditUserProfile,
  onViewUserPhoto,
  onClearChat,
  onClose,
}: DetailsPanelProps) {
  return (
    <aside className="fixed inset-0 z-40 flex h-[100dvh] w-full flex-col bg-black text-[#F5F5F5] md:static md:w-[300px] md:shrink-0 md:border-l md:border-[#262626]">
      {/* Header */}
      <header className="flex h-16 shrink-0 items-center justify-between border-b border-[#262626] px-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            aria-label="Back"
            className="flex h-9 w-9 items-center justify-center rounded-full text-[#F5F5F5] transition hover:bg-[#262626] md:hidden"
          >
            <ArrowLeft className="h-5 w-5" strokeWidth={1.75} />
          </button>
          <span className="text-[15px] font-semibold text-[#F5F5F5]">
            Details
          </span>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close details"
          className="hidden h-9 w-9 items-center justify-center rounded-full text-[#F5F5F5] transition hover:bg-[#262626] md:flex"
        >
          <X className="h-5 w-5" strokeWidth={1.75} />
        </button>
      </header>

      <div className="no-scrollbar flex-1 overflow-y-auto">
        {/* Aarvi Profile Summary (click photo to view full-screen) */}
        <div className="flex flex-col items-center px-5 py-6 text-center">
          <button
            type="button"
            onClick={onViewAarviPhoto}
            aria-label="View Aarvi profile photo"
            className="rounded-full transition hover:opacity-90"
          >
            <AarviAvatar size={72} online />
          </button>
          <h2 className="mt-3 text-[15px] font-semibold text-[#F5F5F5]">
            Aarvi
          </h2>
          <p className="mt-0.5 text-[12px] text-[#A8A8A8]">@aarvi.21</p>
          <p className="mt-2 text-[13px] text-[#A8A8A8]">
            21 · Always down to talk or hop on a quick call.
          </p>
        </div>

        {/* Voice Style */}
        <div className="border-t border-[#262626] px-4 py-4">
          <h3 className="mb-2.5 text-[12px] font-semibold uppercase tracking-wide text-[#A8A8A8]">
            Voice Style
          </h3>
          <div className="flex flex-col gap-1">
            {voices.map((voice) => {
              const active = voice.id === selectedVoiceId;
              return (
                <button
                  key={voice.id}
                  type="button"
                  onClick={() => onSelectVoice(voice.id)}
                  className={`flex items-center justify-between rounded-lg px-3 py-2 text-left transition ${
                    active ? "bg-[#262626]" : "hover:bg-[#121212]"
                  }`}
                >
                  <div>
                    <div className="text-[14px] font-medium text-[#F5F5F5]">
                      {voice.name}
                    </div>
                    <div className="text-[12px] text-[#A8A8A8]">
                      {voice.tag}
                    </div>
                  </div>
                  {active && (
                    <span className="h-2 w-2 rounded-full bg-[#0095F6]" />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Language */}
        <div className="border-t border-[#262626] px-4 py-4">
          <h3 className="mb-2.5 text-[12px] font-semibold uppercase tracking-wide text-[#A8A8A8]">
            Language
          </h3>
          <select
            value={selectedLanguage}
            onChange={(e) => onSelectLanguage(e.target.value)}
            className="w-full rounded-lg border border-[#262626] bg-[#121212] px-3 py-2 text-[14px] text-[#F5F5F5] outline-none focus:border-[#363636]"
          >
            {languages.map((lang) => (
              <option key={lang.id} value={lang.id}>
                {lang.label}
              </option>
            ))}
          </select>
        </div>

        {/* Call Greeting Toggle */}
        <div className="border-t border-[#262626] px-4 py-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-[14px] font-medium text-[#F5F5F5]">
                Greet on call pickup
              </div>
              <div className="text-[12px] text-[#A8A8A8]">
                Aarvi says hi right when call connects
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={autoGreet}
              onClick={onToggleAutoGreet}
              className={`relative h-6 w-11 shrink-0 rounded-full transition ${
                autoGreet ? "bg-[#0095F6]" : "bg-[#363636]"
              }`}
            >
              <span
                className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white transition-transform ${
                  autoGreet ? "translate-x-5" : "translate-x-0"
                }`}
              />
            </button>
          </div>
        </div>

        {/* Clear Chat */}
        <div className="border-t border-[#262626] px-4 py-3.5">
          <button
            type="button"
            onClick={() => {
              onClearChat();
              onClose();
            }}
            className="w-full py-1.5 text-left text-[15px] font-medium text-[#ED4956] transition hover:opacity-80"
          >
            Clear chat
          </button>
        </div>
      </div>

      {/* Mobile Bottom Personal Profile Bar */}
      <div className="flex shrink-0 items-center justify-between gap-3 border-t border-[#262626] px-4 pb-[max(0.85rem,env(safe-area-inset-bottom))] pt-3 md:hidden">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={userProfile.photoUrl ? onViewUserPhoto : onEditUserProfile}
            aria-label="Your profile photo"
            className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#262626] text-[#A8A8A8]"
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
          onClick={onEditUserProfile}
          aria-label="Edit your profile"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#A8A8A8] transition hover:bg-[#262626] hover:text-[#F5F5F5]"
        >
          <Pencil className="h-4 w-4" strokeWidth={1.75} />
        </button>
      </div>
    </aside>
  );
}
