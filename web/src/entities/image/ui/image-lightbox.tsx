"use client";

import { useEffect } from "react";
import { withBase } from "@/shared/api";
import type { ImageOption } from "@/shared/api/generated/model";

interface Props {
  content: ImageOption;
  title: string;
  onClose: () => void;
}

export function ImageLightbox({ content, title, onClose }: Props) {
  useEffect(() => {
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 p-6"
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label="닫기"
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-gray-900/85"
      />
      <img
        src={withBase(content.image_url)}
        alt={content.brief.concept}
        className="relative max-h-[80vh] max-w-full rounded-lg object-contain shadow-2xl"
      />
      <div className="relative max-w-3xl text-center text-sm text-white">
        <p className="font-semibold">{title}</p>
        <p className="mt-1 text-gray-300">{content.brief.concept}</p>
      </div>
      <button onClick={onClose} className="relative rounded-full bg-white/15 px-4 py-1.5 text-sm text-white hover:bg-white/25">
        닫기 (Esc)
      </button>
    </div>
  );
}
