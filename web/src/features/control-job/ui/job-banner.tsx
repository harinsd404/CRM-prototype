"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useWriteRun, type StepName } from "@/entities/run";
import { errorMessage } from "@/shared/api";
import { getGetRunQueryKey, useCancelJob } from "@/shared/api/generated/endpoints/runs/runs";
import type { Job } from "@/shared/api/generated/model";
import { formatElapsed, useElapsed } from "@/shared/lib";
import { Button, Spinner, showToast } from "@/shared/ui";

const TYPICAL_TIME: Record<StepName, string> = {
  pod: "10~20초",
  copy: "30~60초",
  image: "Pod당 1~3분",
};

export function JobBanner({ runId, job, onStopped }: { runId: string; job: Job; onStopped: (jobId: string) => void }) {
  const write = useWriteRun();
  const elapsed = useElapsed(job.id);
  const client = useQueryClient();
  const cancel = useCancelJob({
    mutation: {
      onSuccess: write,
      onError: (error) => {
        showToast(errorMessage(error));
        void client.invalidateQueries({ queryKey: getGetRunQueryKey(runId) });
      },
    },
  });
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-primary-soft px-3 py-2 text-sm text-gray-700">
      <Spinner className="h-4 w-4" />
      <p className="flex-1">
        {job.slot ? `'${job.slot}' ` : ""}
        {job.kind === "revise" ? "수정 요청을 처리" : "생성"}하는 중 · {formatElapsed(elapsed)} 경과
        {job.kind === "generate" && <span className="text-gray-500"> (보통 {TYPICAL_TIME[job.step]})</span>}
      </p>
      <Button
        size="sm"
        onClick={() => {
          onStopped(job.id);
          cancel.mutate({ runId });
        }}
        disabled={cancel.isPending}
      >
        {cancel.isPending ? "멈추는 중…" : "생성 중지"}
      </Button>
    </div>
  );
}
