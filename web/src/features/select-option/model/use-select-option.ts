"use client";

import { useWriteRun, type StepContents, type StepName } from "@/entities/run";
import { useSelectOption as useSelectOptionMutation } from "@/shared/api/generated/endpoints/runs/runs";
import type { RunState } from "@/shared/api/generated/model";

export function useSelectOption<S extends StepName>(runId: string, step: S) {
  const write = useWriteRun();
  const mutation = useSelectOptionMutation();
  const select = async (slot: string, index: number, edited?: StepContents[S]): Promise<RunState> => {
    const saved = await mutation.mutateAsync({
      runId,
      stepName: step,
      data: { slot, index, edited: (edited as unknown as Record<string, unknown> | undefined) ?? null },
    });
    write(saved);
    return saved;
  };
  return { select, isPending: mutation.isPending };
}
