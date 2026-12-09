"use client";

import { useEffect, useRef } from "react";
import type { Job, RunState } from "@/shared/api/generated/model";

export function useJobFinished(run: RunState, onFinished: (job: Job, failed: boolean) => void) {
  const last = useRef(run.job);
  const notify = useRef(onFinished);
  useEffect(() => {
    notify.current = onFinished;
  });
  useEffect(() => {
    const previous = last.current;
    last.current = run.job;
    if (!previous || previous.error) return;
    if (run.job?.id === previous.id) {
      if (run.job.error) notify.current(previous, true);
      return;
    }
    notify.current(previous, false);
  }, [run.job]);
}
