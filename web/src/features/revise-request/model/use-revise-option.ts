"use client";

import { useWriteRun, type StepName } from "@/entities/run";
import { useReviseOption as useReviseOptionMutation } from "@/shared/api/generated/endpoints/runs/runs";
import type { ReviseRequest, RunState } from "@/shared/api/generated/model";

export function useReviseOption(runId: string, step: StepName) {
  const write = useWriteRun();
  const mutation = useReviseOptionMutation();
  const revise = async (data: ReviseRequest): Promise<RunState> => {
    const started = await mutation.mutateAsync({ runId, stepName: step, data });
    write(started);
    return started;
  };
  return { revise, isPending: mutation.isPending };
}
