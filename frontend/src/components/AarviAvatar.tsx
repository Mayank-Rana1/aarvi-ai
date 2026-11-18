import { useState } from "react";

interface AarviAvatarProps {
  size?: 28 | 36 | 56 | 72;
  online?: boolean;
}

const SIZE_CLASSES: Record<28 | 36 | 56 | 72, string> = {
  28: "h-7 w-7 text-[11px]",
  36: "h-9 w-9 text-xs",
  56: "h-14 w-14 text-base",
  72: "h-[72px] w-[72px] text-xl",
};

export function AarviAvatar({ size = 36, online = false }: AarviAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div className="relative inline-flex shrink-0 items-center justify-center">
      <div
        className={`overflow-hidden rounded-full bg-[#262626] flex items-center justify-center font-semibold text-[#F5F5F5] ${SIZE_CLASSES[size]}`}
      >
        {!imgFailed ? (
          <img
            src="/avatar.jpg"
            alt="Aarvi"
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover"
          />
        ) : (
          <span>A</span>
        )}
      </div>

      {online && (
        <span
          className="absolute bottom-0 right-0 h-[10px] w-[10px] rounded-full bg-[#1ED760] ring-2 ring-[#000000]"
          aria-hidden="true"
        />
      )}
    </div>
  );
}
