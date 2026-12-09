"use client";

import { useEffect, useEffectEvent, useRef, useState, type ChangeEvent, type MouseEvent, type ReactNode } from "react";
import { Button, ErrorText } from "@/shared/ui";
import { averageColor, dominantColors } from "../lib/color-math";
import type { VisiblePhoto } from "../model/photos";

interface Props {
  photos: VisiblePhoto[];
  title: string;
  hint: string;
  onPick: (hex: string) => void;
  onClose: () => void;
  children?: ReactNode;
}

export function PhotoColorPicker({ photos, title, hint, onPick, onClose, children }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [current, setCurrent] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [hover, setHover] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const showing = useRef(0);

  const show = (url: string, revoke = false) => {
    const seq = ++showing.current;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const canvas = canvasRef.current;
      if (seq !== showing.current || !canvas) {
        if (revoke) URL.revokeObjectURL(url);
        return;
      }
      const scale = Math.min(1, 640 / img.width, 360 / img.height);
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
      if (revoke) URL.revokeObjectURL(url);
      try {
        setSuggestions(dominantColors(canvas));
        setError(null);
      } catch {
        setError("이 사진은 색을 읽을 수 없습니다. 파일로 올려 주세요.");
      }
      setCurrent(url);
    };
    img.onerror = () => {
      if (revoke) URL.revokeObjectURL(url);
      if (seq === showing.current) setError("사진을 불러오지 못했습니다.");
    };
    img.src = url;
  };
  const showFile = (file: File | null | undefined) => {
    if (file?.type.startsWith("image/")) show(URL.createObjectURL(file), true);
  };

  const onOpen = useEffectEvent(() => {
    const first = photos.find((p) => p.label.includes("컬러")) ?? photos[0];
    if (first) show(first.url);
  });
  const onPaste = useEffectEvent((e: ClipboardEvent) => showFile([...(e.clipboardData?.files ?? [])][0]));
  const onKey = useEffectEvent((e: KeyboardEvent) => e.key === "Escape" && onClose());

  useEffect(() => {
    onOpen();
    const paste = (e: ClipboardEvent) => onPaste(e);
    const key = (e: KeyboardEvent) => onKey(e);
    window.addEventListener("paste", paste);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("paste", paste);
      window.removeEventListener("keydown", key);
    };
  }, []);

  const colorAt = (e: MouseEvent<HTMLCanvasElement>) => {
    const canvas = e.currentTarget;
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * canvas.width);
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * canvas.height);
    return averageColor(canvas, x, y);
  };

  return (
    <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-50 flex items-start justify-center p-4 pt-[8vh]">
      <button type="button" tabIndex={-1} aria-label="닫기" onClick={onClose} className="absolute inset-0 cursor-default bg-black/40" />
      <div className="relative max-h-[86vh] w-full max-w-3xl overflow-y-auto overscroll-contain rounded-xl bg-white p-5 shadow-xl">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold">{title}</h3>
          <Button variant="primary" size="sm" onClick={onClose}>
            완료
          </Button>
        </div>
        <p className="mt-1 text-xs text-gray-500">{hint}</p>

        <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
          {photos.map((photo) => (
            <button
              key={photo.url}
              type="button"
              onClick={() => show(photo.url)}
              title={photo.label}
              className={`h-14 w-14 shrink-0 overflow-hidden rounded-lg border bg-gray-50 ${current === photo.url ? "ring-2 ring-primary" : ""}`}
            >
              <img src={photo.url} alt={photo.label} className="h-full w-full object-contain" />
            </button>
          ))}
          <label
            className="flex h-14 w-24 shrink-0 cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed text-[11px] leading-tight text-gray-500 hover:bg-gray-50"
            title="파일을 고르거나, 이 창에서 Ctrl+V로 붙여 넣으세요"
          >
            사진 올리기
            <span className="text-gray-400">또는 Ctrl+V</span>
            <input
              type="file"
              accept="image/*"
              onChange={(e: ChangeEvent<HTMLInputElement>) => {
                showFile(e.target.files?.[0]);
                e.target.value = "";
              }}
              className="hidden"
            />
          </label>
        </div>

        {error && (
          <div className="mt-2 text-xs text-danger">
            <ErrorText message={error} />
          </div>
        )}
        <canvas
          ref={canvasRef}
          onMouseMove={(e) => current && setHover(colorAt(e))}
          onMouseLeave={() => setHover(null)}
          onClick={(e) => current && onPick(colorAt(e))}
          className={`mt-3 max-w-full cursor-crosshair rounded-lg border ${current ? "" : "hidden"}`}
        />
        {!current && !error && <p className="mt-3 text-xs text-gray-400">위에서 사진을 고르거나 올려 주세요.</p>}

        {current && (
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
            <span className="text-gray-500">많이 쓰인 색</span>
            {suggestions.map((hex) => (
              <button
                key={hex}
                type="button"
                onClick={() => onPick(hex)}
                aria-label={hex}
                className="h-6 w-6 rounded-full ring-1 ring-black/10 hover:ring-2 hover:ring-primary"
                style={{ background: hex }}
                title={hex}
              />
            ))}
            {hover && (
              <span className="ml-auto flex items-center gap-1 font-mono text-gray-600">
                <span className="h-4 w-4 rounded-full ring-1 ring-black/10" style={{ background: hover }} />
                {hover}
              </span>
            )}
          </div>
        )}
        {children}
      </div>
    </div>
  );
}
