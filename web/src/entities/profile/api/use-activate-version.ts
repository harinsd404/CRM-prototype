"use client";

import { errorMessage } from "@/shared/api";
import { useActivateProfileVersion } from "@/shared/api/generated/endpoints/templates/templates";
import { confirmAction } from "@/shared/ui";
import type { ProfileVersion } from "../model/version";
import { useRefreshTemplateProfile } from "./invalidate";

export type ProfileReport = (result: { message?: string; error?: string }) => void;

export function useActivateVersion(templateId: number, report: ProfileReport) {
  const refresh = useRefreshTemplateProfile();
  const mutation = useActivateProfileVersion();
  const activate = async (version: ProfileVersion, unsavedChanges: boolean) => {
    const proposed = version.status === "proposed";
    const verb = proposed ? "승인" : "되돌리기";
    const lose = unsavedChanges ? "\n직접 고치던 내용(저장 전)은 사라집니다." : "";
    const ok = await confirmAction(
      `v${version.version}을(를) ${verb}합니다. 모든 사용자의 다음 생성부터 바로 쓰입니다.${lose}`,
      { confirmLabel: verb },
    );
    if (!ok) return;
    report({});
    try {
      await mutation.mutateAsync({ templateId, version: version.version });
      await refresh(templateId);
      report({
        message: proposed
          ? `개선안 v${version.version}을 승인했습니다. 반영한 피드백은 '반영함'으로 바꿨습니다.`
          : `v${version.version}으로 되돌렸습니다.`,
      });
    } catch (error) {
      report({ error: errorMessage(error) });
    }
  };
  return { activate, isPending: mutation.isPending };
}
