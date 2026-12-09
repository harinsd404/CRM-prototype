"use client";

import { useQueryClient } from "@tanstack/react-query";
import { getRunFeedbackQueryKey, useDeleteFeedback } from "@/shared/api/generated/endpoints/feedback/feedback";
import { errorMessage } from "@/shared/api";
import { confirmAction, showToast } from "@/shared/ui";

export function useDeleteRunFeedback(runId: string) {
  const client = useQueryClient();
  const mutation = useDeleteFeedback({
    mutation: {
      onSettled: () => client.invalidateQueries({ queryKey: getRunFeedbackQueryKey(runId) }),
      onError: (error) => showToast(errorMessage(error)),
    },
  });
  return async (feedbackId: number) => {
    if (!(await confirmAction("이 피드백을 지웁니다. 되돌릴 수 없습니다.", { confirmLabel: "지우기", danger: true }))) return;
    mutation.mutate({ feedbackId });
  };
}
