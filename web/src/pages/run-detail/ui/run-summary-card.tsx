import { ColorChips } from "@/entities/run";
import type { RunState } from "@/shared/api/generated/model";

export function RunSummaryCard({ run }: { run: RunState }) {
  return (
    <section className="rounded-xl border bg-white p-5 text-sm">
      <p>
        <span className="font-semibold">{run.input.target_id}</span> {run.input.persona} · 소구 강도 {run.input.mood}
      </p>
      <p className="mt-1 text-gray-600">
        {run.input.product_name} · <ColorChips value={run.input.colors} />
      </p>
    </section>
  );
}
