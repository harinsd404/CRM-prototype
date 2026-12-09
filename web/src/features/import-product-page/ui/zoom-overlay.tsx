"use client";

import { useEffect } from "react";

export function ZoomOverlay({ src, onClose }: { src: string; onClose: () => void }) {
  useEffect(() => {
    const close = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [onClose]);
  return (
    <div role="dialog" aria-modal="true" aria-label="사진 크게 보기" className="fixed inset-0 z-50 flex items-center justify-center p-6">
      <button type="button" tabIndex={-1} aria-label="닫기" onClick={onClose} className="absolute inset-0 cursor-default bg-black/70" />
      <img src={src} alt="" referrerPolicy="no-referrer" className="relative max-h-full max-w-full rounded-lg bg-white object-contain" />
      <button type="button" onClick={onClose} className="absolute right-4 top-4 rounded-full bg-white px-3 py-1 text-sm">
        닫기 ✕
      </button>
    </div>
  );
}
