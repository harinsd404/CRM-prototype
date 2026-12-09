"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Adjust as ImageAdjust } from "../model/adjust";
import { DEFAULT_ADJUST, adjustStyle, sameAdjust } from "../model/adjust";
import { MAX_ZOOM, MIN_ZOOM, adjustFromRect, clamp, imageRect, round2, type Rect } from "../model/crop";

interface Props {
  frame: HTMLIFrameElement | null;
  frameVersion: number;
  toolbarHost: HTMLElement | null;
  target: string | null;
  value: ImageAdjust;
  disabled: boolean;
  onPick: (pod: string) => void;
  onChange: (adjust: ImageAdjust) => void;
  onDone: () => void;
}

const primaryColor = () =>
  getComputedStyle(document.documentElement).getPropertyValue("--color-primary").trim() || "#1868d0";
const STYLE_ID = "crm-edit-style";
const OVERLAY_ID = "crm-crop";
const EDIT_CSS = `
  section[data-pod] .media { cursor: pointer; }
  section[data-pod] .media::after { content: ""; position: absolute; inset: 0; z-index: 3; pointer-events: none; }
  section[data-pod] .media:hover::after { border: 4px dashed rgba(33,137,255,.9); }
  #${OVERLAY_ID} img { user-select: none; -webkit-user-drag: none; }
`;

type Corner = "nw" | "ne" | "sw" | "se";
const CORNERS: Corner[] = ["nw", "ne", "sw", "se"];

function findMedia(doc: Document, pod: string) {
  return doc.querySelector<HTMLElement>(`section[data-pod="${CSS.escape(pod)}"] .media`);
}

function mediaRect(doc: Document, media: HTMLElement): Rect {
  const r = media.getBoundingClientRect();
  const win = doc.defaultView!;
  return { left: r.left + win.scrollX, top: r.top + win.scrollY, width: r.width, height: r.height };
}

function place(el: HTMLElement, r: Rect) {
  Object.assign(el.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
}

export function FrameCrop({ frame, frameVersion, toolbarHost, target, value, disabled, onPick, onChange, onDone }: Props) {
  const [needZoomFor, setNeedZoomFor] = useState<string | null>(null);
  const needZoom = target !== null && needZoomFor === target;
  const latest = useRef({ value, disabled, target, onPick, onChange, onDone });
  useEffect(() => {
    latest.current = { value, disabled, target, onPick, onChange, onDone };
  });
  const draw = useRef<(() => void) | null>(null);

  useEffect(() => {
    const doc = frame?.contentDocument;
    if (!doc?.head) return;
    if (!doc.getElementById(STYLE_ID)) {
      const style = doc.createElement("style");
      style.id = STYLE_ID;
      style.textContent = EDIT_CSS;
      doc.head.appendChild(style);
    }
    const click = (e: MouseEvent) => {
      const el = e.target as Element | null;
      if (el?.closest(`#${OVERLAY_ID}`)) return;
      const pod = el?.closest(".media")?.closest<HTMLElement>("section[data-pod]")?.dataset.pod;
      if (pod && !latest.current.disabled) latest.current.onPick(pod);
      else if (latest.current.target) latest.current.onDone();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && latest.current.onDone();
    doc.addEventListener("click", click);
    doc.addEventListener("keydown", key);
    return () => {
      doc.removeEventListener("click", click);
      doc.removeEventListener("keydown", key);
    };
  }, [frame, frameVersion]);

  useEffect(() => {
    const doc = frame?.contentDocument;
    const media = target && doc ? findMedia(doc, target) : null;
    const src = media?.querySelector("img")?.getAttribute("src");
    if (!doc || !media || !src) return;

    const make = <K extends keyof HTMLElementTagNameMap>(tag: K, style: Partial<CSSStyleDeclaration>) => {
      const el = doc.createElement(tag);
      Object.assign(el.style, { position: "absolute", boxSizing: "border-box" }, style);
      return el;
    };
    const root = make("div", {
      left: "0",
      top: "0",
      width: "100%",
      height: `${doc.documentElement.scrollHeight}px`,
      overflow: "hidden",
      pointerEvents: "none",
      zIndex: "2147483000",
    });
    root.id = OVERLAY_ID;
    const ghost = make("img", {
      opacity: "0.45",
      objectFit: "cover",
      pointerEvents: "auto",
      cursor: "grab",
      touchAction: "none",
    });
    ghost.src = src;
    ghost.draggable = false;
    ghost.alt = "";
    const outline = make("div", { borderStyle: "solid", borderColor: "rgba(33,137,255,.9)", pointerEvents: "none" });
    const window_ = make("div", { borderStyle: "solid", borderColor: primaryColor(), pointerEvents: "auto", cursor: "grab", touchAction: "none" });
    const handles = Object.fromEntries(
      CORNERS.map((corner) => {
        const handle = make("div", {
          background: "#fff",
          borderStyle: "solid",
          borderColor: primaryColor(),
          boxShadow: "0 1px 4px rgba(0,0,0,.35)",
          pointerEvents: "auto",
          touchAction: "none",
          cursor: corner === "nw" || corner === "se" ? "nwse-resize" : "nesw-resize",
        });
        handle.dataset.corner = corner;
        return [corner, handle];
      }),
    ) as Record<Corner, HTMLDivElement>;
    root.append(ghost, outline, window_, ...CORNERS.map((c) => handles[c]));
    doc.body.appendChild(root);

    draw.current = () => {
      const scale = frame.getBoundingClientRect().width / (frame.offsetWidth || 1) || 1;
      const px = (n: number) => `${n / scale}px`;
      outline.style.borderWidth = px(1.5);
      window_.style.borderWidth = px(3);
      for (const corner of CORNERS) {
        Object.assign(handles[corner].style, {
          width: px(16),
          height: px(16),
          marginLeft: px(-8),
          marginTop: px(-8),
          borderWidth: px(2.5),
          borderRadius: px(4),
        });
      }
      const f = mediaRect(doc, media);
      const current = latest.current.value;
      const r = imageRect(f, current);
      place(ghost, r);
      ghost.style.objectPosition = `${current.x}% ${current.y}%`;
      place(outline, r);
      place(window_, f);
      const [hx, hy] = [f.left - r.left, f.top - r.top];
      ghost.style.clipPath = `path(evenodd, "M0 0H${r.width}V${r.height}H0Z M${hx} ${hy}h${f.width}v${f.height}h${-f.width}Z")`;
      const margin = 10 / scale;
      const maxX = doc.documentElement.clientWidth - margin;
      const maxY = doc.documentElement.scrollHeight - margin;
      for (const corner of CORNERS) {
        const x = corner.endsWith("w") ? r.left : r.left + r.width;
        const y = corner.startsWith("n") ? r.top : r.top + r.height;
        Object.assign(handles[corner].style, { left: `${clamp(x, margin, maxX)}px`, top: `${clamp(y, margin, maxY)}px` });
      }
    };
    draw.current();

    type Drag =
      | { mode: "move"; px: number; py: number; frame: Rect; start: Rect; zoom: number }
      | { mode: "resize"; corner: Corner; ax: number; ay: number; frame: Rect };
    let drag: Drag | null = null;

    const down = (e: PointerEvent) => {
      if (e.button !== 0 || latest.current.disabled) return;
      e.preventDefault();
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      const f = mediaRect(doc, media);
      const r = imageRect(f, latest.current.value);
      const corner = (e.currentTarget as HTMLElement).dataset.corner as Corner | undefined;
      if (corner) {
        const ax = corner.endsWith("w") ? r.left + r.width : r.left;
        const ay = corner.startsWith("n") ? r.top + r.height : r.top;
        drag = { mode: "resize", corner, ax, ay, frame: f };
      } else {
        drag = { mode: "move", px: e.pageX, py: e.pageY, frame: f, start: r, zoom: latest.current.value.zoom };
      }
    };
    const move = (e: PointerEvent) => {
      if (!drag) return;
      let next: ImageAdjust;
      if (drag.mode === "move") {
        if (drag.zoom <= MIN_ZOOM + 0.001) {
          setNeedZoomFor(latest.current.target);
          return;
        }
        next = adjustFromRect(drag.frame, drag.zoom, drag.start.left + e.pageX - drag.px, drag.start.top + e.pageY - drag.py);
      } else {
        const { corner, ax, ay, frame: f } = drag;
        const sx = (corner.endsWith("w") ? ax - e.pageX : e.pageX - ax) / f.width;
        const sy = (corner.startsWith("n") ? ay - e.pageY : e.pageY - ay) / f.height;
        const zoom = clamp(Math.max(sx, sy), MIN_ZOOM, MAX_ZOOM);
        const left = corner.endsWith("w") ? ax - f.width * zoom : ax;
        const top = corner.startsWith("n") ? ay - f.height * zoom : ay;
        next = adjustFromRect(f, zoom, left, top);
        setNeedZoomFor(null);
      }
      if (!sameAdjust(next, latest.current.value)) latest.current.onChange(next);
    };
    const up = () => {
      drag = null;
    };
    const wheel = (e: WheelEvent) => {
      if (latest.current.disabled) return;
      e.preventDefault();
      const current = latest.current.value;
      const zoom = round2(clamp(current.zoom - e.deltaY * 0.002, MIN_ZOOM, MAX_ZOOM));
      if (zoom !== current.zoom) {
        setNeedZoomFor(null);
        latest.current.onChange({ ...current, zoom });
      }
    };
    const reset = () => !latest.current.disabled && latest.current.onChange(DEFAULT_ADJUST);

    for (const el of [ghost, window_, ...CORNERS.map((c) => handles[c])]) el.addEventListener("pointerdown", down);
    for (const el of [ghost, window_]) {
      el.addEventListener("wheel", wheel, { passive: false });
      el.addEventListener("dblclick", reset);
    }
    root.addEventListener("pointermove", move);
    root.addEventListener("pointerup", up);
    root.addEventListener("pointercancel", up);
    return () => {
      draw.current = null;
      root.remove();
    };
  }, [frame, frameVersion, target]);

  useEffect(() => {
    const doc = frame?.contentDocument;
    const img = target && doc ? findMedia(doc, target)?.querySelector("img") : null;
    if (img) Object.assign(img.style, adjustStyle(value));
    draw.current?.();
  }, [frame, frameVersion, target, value]);

  useEffect(() => {
    if (!target) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      latest.current.onDone();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [target]);

  if (!target || !toolbarHost) return null;
  const percent = Math.round(value.zoom * 100);
  const setZoom = (zoom: number) => {
    setNeedZoomFor(null);
    onChange({ ...value, zoom: round2(clamp(zoom, MIN_ZOOM, MAX_ZOOM)) });
  };

  return createPortal(
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-gray-900 px-3 py-1.5 text-xs text-white">
      <span className="font-semibold">{target} 사진</span>
      <span className="text-gray-300">
        {needZoom
          ? "모서리를 끌어 사진을 키우면 위치를 옮길 수 있습니다"
          : "사진을 끌어 위치 · 모서리를 끌어 크기 · 두 번 눌러 원래대로"}
      </span>
      <span className="ml-auto flex items-center gap-1.5">
        <button
          type="button"
          aria-label="작게"
          onClick={() => setZoom(value.zoom - 0.1)}
          disabled={disabled || value.zoom <= MIN_ZOOM}
          className="h-6 w-6 rounded bg-white/10 hover:bg-white/20 disabled:opacity-30"
        >
          −
        </button>
        <input
          type="range"
          aria-label="크기"
          min={MIN_ZOOM * 100}
          max={MAX_ZOOM * 100}
          step={5}
          value={percent}
          disabled={disabled}
          onChange={(e) => setZoom(Number(e.target.value) / 100)}
          className="w-28 accent-primary"
        />
        <button
          type="button"
          aria-label="크게"
          onClick={() => setZoom(value.zoom + 0.1)}
          disabled={disabled || value.zoom >= MAX_ZOOM}
          className="h-6 w-6 rounded bg-white/10 hover:bg-white/20 disabled:opacity-30"
        >
          +
        </button>
        <span className="w-10 text-right tabular-nums">{percent}%</span>
        <button
          type="button"
          onClick={() => onChange(DEFAULT_ADJUST)}
          disabled={disabled || sameAdjust(value, DEFAULT_ADJUST)}
          className="rounded px-2 py-1 hover:bg-white/10 disabled:opacity-30"
        >
          원래대로
        </button>
        <button type="button" onClick={onDone} className="rounded bg-primary px-3 py-1 font-semibold hover:bg-primary-hover">
          완료
        </button>
      </span>
    </div>,
    toolbarHost,
  );
}
