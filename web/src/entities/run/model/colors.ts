export interface ColorRow {
  name: string;
  hex: string;
}

export const HEX_IN_TEXT = /\(?\s*#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})\s*\)?/;
export const FULL_HEX = /^#[0-9A-F]{6}$/;

export function normalizeHex(raw: string): string {
  let code = raw.trim().replace(/^#/, "").toUpperCase();
  if (/^[0-9A-F]{3}$/.test(code)) code = code.split("").map((c) => c + c).join("");
  return code ? `#${code}` : "";
}

export function parseColors(value: string): ColorRow[] {
  return value
    .split(",")
    .map((item) => {
      const match = item.match(HEX_IN_TEXT);
      return { name: item.replace(HEX_IN_TEXT, "").trim(), hex: match ? normalizeHex(match[1]) : "" };
    })
    .filter((row) => row.name);
}

export function serializeColors(rows: ColorRow[]): string {
  return rows
    .filter((row) => row.name.trim())
    .map((row) => (FULL_HEX.test(row.hex) ? `${row.name.trim()} ${row.hex}` : row.name.trim()))
    .join(", ");
}
