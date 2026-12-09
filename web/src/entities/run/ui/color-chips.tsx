import { parseColors } from "../model/colors";

export function ColorChips({ value }: { value: string }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 align-middle">
      {parseColors(value).map((row) => (
        <span key={row.name} className="inline-flex items-center gap-1">
          <span className="h-3 w-3 rounded-full border" style={{ background: row.hex || "#D9D9D9" }} title={row.hex} />
          {row.name}
        </span>
      ))}
    </span>
  );
}
