import type { ImageAdjust } from "@/shared/api/generated/model";

export type Adjust = Required<ImageAdjust>;

export const DEFAULT_ADJUST: Adjust = { zoom: 1, x: 50, y: 50 };

export const fullAdjust = (a: ImageAdjust | undefined): Adjust => ({
  zoom: a?.zoom ?? DEFAULT_ADJUST.zoom,
  x: a?.x ?? DEFAULT_ADJUST.x,
  y: a?.y ?? DEFAULT_ADJUST.y,
});

export function sameAdjust(a: ImageAdjust, b: ImageAdjust) {
  const [p, q] = [fullAdjust(a), fullAdjust(b)];
  return p.zoom === q.zoom && p.x === q.x && p.y === q.y;
}

export function adjustStyle(adjust: ImageAdjust) {
  const { zoom, x, y } = fullAdjust(adjust);
  const point = `${x}% ${y}%`;
  return { objectPosition: point, transform: `scale(${zoom})`, transformOrigin: point };
}
