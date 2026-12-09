"use client";

import { useWriteRun } from "@/entities/run";
import { useKeepImage as useKeepImageMutation } from "@/shared/api/generated/endpoints/runs/runs";

export function useKeepImage(runId: string) {
  const write = useWriteRun();
  const mutation = useKeepImageMutation();
  const keep = async (slot: string) => write(await mutation.mutateAsync({ runId, slot: encodeURIComponent(slot) }));
  return { keep, isPending: mutation.isPending };
}
