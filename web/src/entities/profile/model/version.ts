import type { ProfileVersionOut } from "@/shared/api/generated/model";
import { formatDateTime } from "@/shared/lib";

export type ProfileVersion = ProfileVersionOut;

export const VERSION_STATUS_LABELS: Record<string, string> = {
  active: "사용 중",
  archived: "예전 버전",
  proposed: "개선안 (승인 전)",
  rejected: "거절함",
};

export const VERSION_SOURCE_LABELS: Record<string, string> = {
  seed: "기본값",
  ai: "AI가 사진으로 만듦",
  manual: "직접 고침",
  feedback: "피드백 개선안",
  run: "실행에서 저장",
};

export const formatVersionDate = formatDateTime;
