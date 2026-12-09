"use client";

import { useRefreshFeedback, type FeedbackStatus } from "@/entities/feedback";
import { errorMessage } from "@/shared/api";
import { useDeleteFeedback, useUpdateFeedbackStatus } from "@/shared/api/generated/endpoints/feedback/feedback";
import { confirmAction, showToast } from "@/shared/ui";

export function useFeedbackActions() {
  const refresh = useRefreshFeedback();
  const onError = (error: unknown) => showToast(errorMessage(error).split("\n")[0]);
  const update = useUpdateFeedbackStatus({ mutation: { onSettled: refresh, onError } });
  const remove = useDeleteFeedback({ mutation: { onSettled: refresh, onError } });
  return {
    setStatus: (feedbackId: number, status: FeedbackStatus) => update.mutate({ feedbackId, data: { status } }),
    remove: async (feedbackId: number) => {
      if (!(await confirmAction("이 피드백을 지웁니다. 되돌릴 수 없습니다.", { confirmLabel: "지우기", danger: true }))) return;
      remove.mutate({ feedbackId });
    },
  };
}
