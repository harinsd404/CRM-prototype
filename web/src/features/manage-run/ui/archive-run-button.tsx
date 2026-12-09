"use client";

import type { RunSummary } from "@/shared/api/generated/model";
import { errorMessage } from "@/shared/api";
import { notifyUndo, showToast } from "@/shared/ui";
import { useUpdateRunSummary } from "../model/use-update-run";

export function ArchiveRunButton({ run }: { run: RunSummary }) {
  const { update, isPending } = useUpdateRunSummary();
  const toggle = async (archived: boolean) => {
    try {
      await update(run.id, { archived });
      notifyUndo(archived ? "작업을 보관함으로 옮겼습니다." : "작업을 보관함에서 꺼냈습니다.", () =>
        update(run.id, { archived: !archived }).catch((e) => showToast(errorMessage(e))),
      );
    } catch (e) {
      showToast(errorMessage(e));
    }
  };
  return (
    <button onClick={() => toggle(!run.archived)} disabled={isPending} className="text-gray-500 hover:text-gray-900">
      {run.archived ? "꺼내기" : "보관"}
    </button>
  );
}
