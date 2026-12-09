"use client";

import { useState } from "react";
import { ProfileDiff, ProfileEditor, diffProfiles, useRefreshTemplateProfile, type ProfileReport } from "@/entities/profile";
import { errorMessage } from "@/shared/api";
import { useSaveProfile } from "@/shared/api/generated/endpoints/templates/templates";
import type { ProductProfile } from "@/shared/api/generated/model";
import { useLeaveGuard } from "@/shared/lib";
import { Button, confirmAction } from "@/shared/ui";

interface Props {
  templateId: number;
  activeVersion: number | null;
  active: ProductProfile;
  draft: ProductProfile;
  onDraftChange: (draft: ProductProfile) => void;
  disabled: boolean;
  report: ProfileReport;
}

export function ProfileDraftEditor({ templateId, activeVersion, active, draft, onDraftChange, disabled, report }: Props) {
  const [note, setNote] = useState("");
  const refresh = useRefreshTemplateProfile();
  const saveProfile = useSaveProfile();
  const changed = diffProfiles(active, draft).length;
  useLeaveGuard(changed > 0 ? "저장하지 않은 제품 규칙 수정이 있습니다. 이동하면 사라집니다. 이동할까요?" : null);

  const save = async () => {
    const ok = await confirmAction(
      "이 템플릿의 제품 규칙을 새 버전으로 저장합니다. 모든 사용자의 다음 생성부터 바로 쓰입니다.",
      { confirmLabel: "새 버전 저장" },
    );
    if (!ok) return;
    report({});
    try {
      const saved = await saveProfile.mutateAsync({
        templateId,
        data: { profile: draft, note, base_version: activeVersion },
      });
      setNote("");
      await refresh(templateId);
      report({
        message:
          saved.version !== null
            ? `v${saved.version}으로 저장했습니다.`
            : "정리하고 나니 지금 쓰는 규칙과 같아 새 버전을 만들지 않았습니다.",
      });
    } catch (error) {
      report({ error: errorMessage(error) });
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium">
          직접 고치기 <span className="text-xs font-normal text-gray-500">바뀐 항목 {changed}개</span>
        </p>
        <button
          onClick={() => onDraftChange(active)}
          disabled={changed === 0}
          className="text-sm text-gray-500 underline hover:text-gray-900 disabled:opacity-40"
        >
          고친 내용 버리기
        </button>
      </div>
      <ProfileEditor value={draft} onChange={onDraftChange} lockSlots />
      {changed > 0 && (
        <details className="rounded-lg border">
          <summary className="cursor-pointer px-3 py-2 text-sm">바뀐 점 미리 보기</summary>
          <div className="border-t p-3">
            <ProfileDiff before={active} after={draft} />
          </div>
        </details>
      )}
      <div className="flex flex-wrap gap-2">
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="무엇을 왜 바꿨는지 (버전 기록에 남음)"
          aria-label="바꾼 이유"
          maxLength={1000}
          className="min-w-64 flex-1 rounded-lg border bg-white p-2 text-sm"
        />
        <Button variant="primary" onClick={save} disabled={disabled || changed === 0}>
          {saveProfile.isPending ? "저장 중…" : "새 버전으로 저장"}
        </Button>
      </div>
    </div>
  );
}
