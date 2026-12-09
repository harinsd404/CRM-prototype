"use client";

import { useWriteRun } from "@/entities/run";
import { useUndoJob } from "@/shared/api/generated/endpoints/runs/runs";
import type { UndoPoint } from "@/shared/api/generated/model";
import { Button, ErrorText } from "@/shared/ui";

export function UndoBar({ runId, undo, disabled }: { runId: string; undo: UndoPoint; disabled: boolean }) {
  const write = useWriteRun();
  const mutation = useUndoJob({ mutation: { onSuccess: write } });
  return (
    <div className="mt-3 rounded-lg border px-3 py-2 text-sm text-gray-600">
      <div className="flex flex-wrap items-center gap-3">
        <p className="flex-1">
          {undo.slot ? `'${undo.slot}' ` : ""}
          {undo.kind === "revise" ? "수정 요청" : "다시 생성"} 전 안으로 되돌릴 수 있습니다.
        </p>
        <Button size="sm" onClick={() => mutation.mutate({ runId })} disabled={mutation.isPending || disabled}>
          {mutation.isPending ? "되돌리는 중…" : "되돌리기"}
        </Button>
      </div>
      {mutation.error && (
        <p className="mt-1 text-xs text-danger">
          <ErrorText message={mutation.error.message} />
        </p>
      )}
    </div>
  );
}
