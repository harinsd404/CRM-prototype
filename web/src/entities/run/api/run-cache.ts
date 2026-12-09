"use client";

import { replaceEqualDeep, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { getGetRunQueryKey, getListRunsQueryKey, useGetRun } from "@/shared/api/generated/endpoints/runs/runs";
import type { RunState } from "@/shared/api/generated/model";
import { runningJob } from "../model/steps";

const POLL_MS = 2000;

const isOlder = (next: RunState, current: RunState | undefined) =>
  current !== undefined && current.id === next.id && next.updated_at < current.updated_at;

export function keepNewer(current: unknown, next: unknown) {
  if (isOlder(next as RunState, current as RunState | undefined)) return current;
  return replaceEqualDeep(current, next);
}

export function writeRun(client: QueryClient, run: RunState) {
  client.setQueryData<RunState>(getGetRunQueryKey(run.id), (current) => (isOlder(run, current) ? current : run));
  void client.invalidateQueries({ queryKey: getListRunsQueryKey(), refetchType: "none" });
}

export function useWriteRun() {
  const client = useQueryClient();
  return useCallback((run: RunState) => writeRun(client, run), [client]);
}

export function useRun(runId: string) {
  return useGetRun(runId, {
    query: {
      structuralSharing: keepNewer,
      refetchInterval: (query) => (query.state.data && runningJob(query.state.data) ? POLL_MS : false),
      refetchIntervalInBackground: true,
    },
  });
}
