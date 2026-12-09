export const CHANGED_BLOCK = "border-gray-200 border-l-4 border-l-ink bg-gray-50";

export function ChangedTag() {
  return <span className="rounded bg-ink px-1.5 py-0.5 text-[10px] font-semibold text-white">수정</span>;
}

export function Rationale({ label, text }: { label: string; text: string }) {
  return (
    <details className="border-t pt-2 text-xs">
      <summary className="cursor-pointer text-gray-400 hover:text-gray-700">{label}</summary>
      <p className="mt-1 leading-relaxed text-gray-600">{text}</p>
    </details>
  );
}
