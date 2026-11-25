import { useRef } from "react";
import type { ChangeEvent } from "react";
import { Camera, User, X } from "lucide-react";
import type { UserProfile } from "../types";

interface ProfileModalProps {
  userProfile: UserProfile;
  onUpdateUserProfile: (next: UserProfile) => void;
  onClose: () => void;
}

function resizeImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Failed to read file"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image"));
      img.onload = () => {
        const size = 256;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        const minDim = Math.min(img.width, img.height);
        const sx = (img.width - minDim) / 2;
        const sy = (img.height - minDim) / 2;
        ctx.drawImage(img, sx, sy, minDim, minDim, 0, 0, size, size);
        resolve(canvas.toDataURL("image/jpeg", 0.85));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function ProfileModal({
  userProfile,
  onUpdateUserProfile,
  onClose,
}: ProfileModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handlePhotoChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await resizeImageToDataUrl(file);
      onUpdateUserProfile({ ...userProfile, photoUrl: dataUrl });
    } catch {
      // Ignore invalid image files
    }
    e.target.value = "";
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Edit your profile"
    >
      <div
        className="w-full max-w-sm rounded-2xl border border-[#262626] bg-[#121212] p-5 text-[#F5F5F5]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-4">
          <h3 className="text-[15px] font-semibold text-[#F5F5F5]">
            Your Profile
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#A8A8A8] transition hover:bg-[#262626] hover:text-[#F5F5F5]"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="mb-4 flex flex-col items-center">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            aria-label="Upload your photo"
            className="group relative flex h-[72px] w-[72px] items-center justify-center overflow-hidden rounded-full bg-[#262626] text-[#A8A8A8]"
          >
            {userProfile.photoUrl ? (
              <img
                src={userProfile.photoUrl}
                alt={userProfile.name || "You"}
                className="h-full w-full object-cover"
              />
            ) : (
              <User className="h-7 w-7" strokeWidth={1.75} />
            )}
            <span className="absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 transition group-hover:opacity-100">
              <Camera className="h-5 w-5 text-white" />
            </span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handlePhotoChange}
            className="hidden"
          />

          <div className="mt-2.5 flex items-center gap-3">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="text-[13px] font-semibold text-[#0095F6] transition hover:text-white"
            >
              {userProfile.photoUrl ? "Change photo" : "Add photo"}
            </button>
            {userProfile.photoUrl && (
              <button
                type="button"
                onClick={() =>
                  onUpdateUserProfile({ ...userProfile, photoUrl: "" })
                }
                className="text-[12px] text-[#A8A8A8] transition hover:text-[#ED4956]"
              >
                Remove
              </button>
            )}
          </div>
        </div>

        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-[12px] text-[#A8A8A8]">
              Name
            </label>
            <input
              type="text"
              value={userProfile.name}
              onChange={(e) =>
                onUpdateUserProfile({ ...userProfile, name: e.target.value })
              }
              placeholder="Your name"
              maxLength={60}
              className="w-full rounded-lg border border-[#262626] bg-black px-3 py-2 text-[14px] text-[#F5F5F5] placeholder-[#A8A8A8] outline-none focus:border-[#363636]"
            />
          </div>

          <div>
            <label className="mb-1 block text-[12px] text-[#A8A8A8]">
              About you
            </label>
            <textarea
              rows={3}
              value={userProfile.bio}
              onChange={(e) =>
                onUpdateUserProfile({ ...userProfile, bio: e.target.value })
              }
              placeholder="City, college, hobbies, or anything Aarvi should know..."
              maxLength={240}
              className="no-scrollbar w-full resize-none rounded-lg border border-[#262626] bg-black px-3 py-2 text-[14px] text-[#F5F5F5] placeholder-[#A8A8A8] outline-none focus:border-[#363636]"
            />
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="mt-4 w-full rounded-lg bg-[#0095F6] py-2 text-[14px] font-semibold text-white transition hover:opacity-90"
        >
          Done
        </button>
      </div>
    </div>
  );
}
