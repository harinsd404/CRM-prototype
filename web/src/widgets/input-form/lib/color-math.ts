export const toHex = (r: number, g: number, b: number) =>
  "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase();

export function guessName(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const s = max === min ? 0 : (max - min) / (1 - Math.abs(2 * l - 1));
  if (s < 0.12 || max - min < 0.06) return l > 0.85 ? "화이트" : l > 0.6 ? "실버" : l > 0.3 ? "그레이" : "블랙";
  let h: number;
  if (max === r) h = ((g - b) / (max - min) + 6) % 6;
  else if (max === g) h = (b - r) / (max - min) + 2;
  else h = (r - g) / (max - min) + 4;
  h *= 60;
  if (l > 0.8 && h > 20 && h < 70) return "크림";
  if (h < 15 || h >= 345) return l > 0.7 ? "핑크" : "레드";
  if (h < 40) return l < 0.45 ? "브라운" : "오렌지";
  if (h < 70) return "옐로";
  if (h < 150) return l > 0.6 ? "민트" : "그린";
  if (h < 190) return "민트";
  if (h < 250) return l > 0.65 ? "스카이블루" : "블루";
  if (h < 290) return l > 0.65 ? "라벤더" : "퍼플";
  return "핑크";
}

export function uniqueName(base: string, taken: string[]): string {
  if (!taken.includes(base)) return base;
  let i = 2;
  while (taken.includes(`${base} ${i}`)) i += 1;
  return `${base} ${i}`;
}

export function dominantColors(canvas: HTMLCanvasElement, count = 8): string[] {
  const context = canvas.getContext("2d");
  if (!context) return [];
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  const buckets = new Map<number, { n: number; r: number; g: number; b: number }>();
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b, a] = [data[i], data[i + 1], data[i + 2], data[i + 3]];
    if (a < 128) continue;
    if (Math.min(r, g, b) > 240 || Math.max(r, g, b) < 15) continue;
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const bucket = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    bucket.n += 1;
    bucket.r += r;
    bucket.g += g;
    bucket.b += b;
    buckets.set(key, bucket);
  }
  const picked: [number, number, number][] = [];
  for (const { n, r, g, b } of [...buckets.values()].sort((x, y) => y.n - x.n)) {
    const rgb: [number, number, number] = [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
    if (picked.every((p) => Math.hypot(p[0] - rgb[0], p[1] - rgb[1], p[2] - rgb[2]) > 48)) picked.push(rgb);
    if (picked.length >= count) break;
  }
  return picked.map(([r, g, b]) => toHex(r, g, b));
}

export function averageColor(canvas: HTMLCanvasElement, x: number, y: number) {
  const context = canvas.getContext("2d");
  if (!context) return "#000000";
  const size = 5;
  const sx = Math.max(0, Math.min(canvas.width - size, x - 2));
  const sy = Math.max(0, Math.min(canvas.height - size, y - 2));
  const { data } = context.getImageData(sx, sy, size, size);
  let r = 0;
  let g = 0;
  let b = 0;
  for (let i = 0; i < data.length; i += 4) {
    r += data[i];
    g += data[i + 1];
    b += data[i + 2];
  }
  const n = data.length / 4;
  return toHex(Math.round(r / n), Math.round(g / n), Math.round(b / n));
}

type EyeDropperCtor = new () => { open: () => Promise<{ sRGBHex: string }> };

export function eyeDropper(): EyeDropperCtor | null {
  if (typeof window === "undefined") return null;
  return (window as unknown as { EyeDropper?: EyeDropperCtor }).EyeDropper ?? null;
}
