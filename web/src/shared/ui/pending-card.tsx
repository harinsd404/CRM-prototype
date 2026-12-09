import { Spinner } from "./icons";

export function PendingCard({ label = "생성 중" }: { label?: string }) {
  return (
    <div className="flex aspect-video items-center justify-center gap-1.5 rounded-xl border border-dashed bg-gray-50 text-sm text-gray-500">
      <Spinner className="h-4 w-4" /> {label}
    </div>
  );
}
