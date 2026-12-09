"use client";

import { useQueryClient } from "@tanstack/react-query";
import { getListRunsQueryKey, useUpdateRun } from "@/shared/api/generated/endpoints/runs/runs";
import type { RunPatch, RunSummary } from "@/shared/api/generated/model";
import { writeRun } from "@/entities/run";

export function useUpdateRunSummary() {
  const client = useQueryClient();
  const mutation = useUpdateRun({
    mutation: {
      onSuccess: (saved) => {
        client.setQueryData<RunSummary[]>(getListRunsQueryKey(), (runs) =>
          runs?.map((r) => (r.id === saved.id ? { ...r, name: saved.name, archived: saved.archived } : r)),
        );
        writeRun(client, saved);
      },
    },
  });
  return {
    ...mutation,
    update: (runId: string, data: RunPatch) => mutation.mutateAsync({ runId, data }),
  };
}
