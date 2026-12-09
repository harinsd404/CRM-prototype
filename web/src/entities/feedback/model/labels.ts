import type { FeedbackOut, FeedbackOutSource, FeedbackOutStatus, FeedbackOutStep } from "@/shared/api/generated/model";

export type Feedback = FeedbackOut;
export type FeedbackStep = FeedbackOutStep;
export type FeedbackSource = FeedbackOutSource;
export type FeedbackStatus = FeedbackOutStatus;

export const FEEDBACK_STEP_LABELS: Record<FeedbackStep, string> = {
  pod: "① Pod 순서·레이아웃",
  copy: "② 카피",
  image: "③ 이미지",
  result: "④ 최종 시안",
};

export const FEEDBACK_SOURCE_LABELS: Record<FeedbackSource, string> = {
  manual: "직접 남김",
  regenerate: "다시 생성 요청",
  revise: "수정 요청",
};

export const FEEDBACK_STATUS_LABELS: Record<FeedbackStatus, string> = {
  open: "확인 전",
  applied: "반영함",
  dismissed: "보류",
};
