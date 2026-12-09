import type { Adjust as ImageAdjust } from "./adjust";

export type Rect = { left: number; top: number; width: number; height: number };

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 3;

export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const round1 = (n: number) => Math.round(n * 10) / 10;
export const round2 = (n: number) => Math.round(n * 100) / 100;

export function imageRect(frame: Rect, a: ImageAdjust): Rect {
  const width = frame.width * a.zoom;
  const height = frame.height * a.zoom;
  return {
    left: frame.left - (a.x / 100) * (width - frame.width),
    top: frame.top - (a.y / 100) * (height - frame.height),
    width,
    height,
  };
}

export function adjustFromRect(frame: Rect, zoom: number, left: number, top: number): ImageAdjust {
  const spanX = frame.width * zoom - frame.width;
  const spanY = frame.height * zoom - frame.height;
  const x = spanX > 0.5 ? ((frame.left - clamp(left, frame.left - spanX, frame.left)) / spanX) * 100 : 50;
  const y = spanY > 0.5 ? ((frame.top - clamp(top, frame.top - spanY, frame.top)) / spanY) * 100 : 50;
  return { zoom: round2(zoom), x: round1(x), y: round1(y) };
}
