"use client";

import { laterStepsHaveWork, useWriteRun, type StepName } from "@/entities/run";
import { useGenerateStep as useGenerateStepMutation } from "@/shared/api/generated/endpoints/runs/runs";
import type { RunState } from "@/shared/api/generated/model";
import { confirmAction } from "@/shared/ui";

export interface GenerateTarget {
  slot?: string;
  slots?: string[];
  feedback?: string;
}

export function useGenerateStep(runId: string, step: StepName) {
  const write = useWriteRun();
  const mutation = useGenerateStepMutation();
  const generate = async ({ slot, slots, feedback }: GenerateTarget = {}): Promise<RunState> => {
    const started = await mutation.mutateAsync({
      runId,
      stepName: step,
      data: { feedback: feedback ?? null, slots: slots ?? null },
      params: slot ? { slot } : undefined,
    });
    write(started);
    return started;
  };
  return { generate, isPending: mutation.isPending };
}

export async function confirmRegenerate(run: RunState, step: StepName) {
  return (
    !laterStepsHaveWork(run, step) ||
    confirmAction("다시 생성하면 뒤 단계 결과가 비워집니다. 생성이 끝난 뒤 '되돌리기'로 되살릴 수 있습니다.", {
      confirmLabel: "다시 생성",
      danger: true,
    })
  );
}
