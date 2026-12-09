const WALL_CLOCK = /^\d{4}-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/;

export function formatDateTime(iso: string) {
  const match = WALL_CLOCK.exec(iso);
  if (!match) return iso;
  const [, month, day, hour, minute] = match;
  return `${Number(month)}월 ${Number(day)}일 ${hour}:${minute}`;
}
