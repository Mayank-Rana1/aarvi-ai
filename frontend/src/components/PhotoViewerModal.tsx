import { useEffect } from "react";
import { X } from "lucide-react";

interface PhotoViewerModalProps {
  src: string;
  alt: string;
  onClose: () => void;
}

export function PhotoViewerModal({ src, alt, onClose }: PhotoViewerModalProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/95 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`${alt} profile photo`}
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Close photo"
        className="absolute right-4 top-4 flex h-10 w-10 items-center justify-center rounded-full bg-[#262626] text-[#F5F5F5] transition hover:bg-[#363636]"
      >
        <X className="h-5 w-5" strokeWidth={1.75} />
      </button>

      <img
        src={src}
        alt={alt}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[85dvh] max-w-[92vw] rounded-2xl object-contain"
      />
    </div>
  );
}
