"use client";

import {
  ProfileDiff,
  formatVersionDate,
  useActivateVersion,
  useRefreshTemplateProfile,
  type ProfileReport,
  type ProfileVersion,
} from "@/entities/profile";
import { errorMessage } from "@/shared/api";
import { useProposeProfile, useRejectProfileVersion } from "@/shared/api/generated/endpoints/templates/templates";
import type { ProductProfile } from "@/shared/api/generated/model";
import { Button } from "@/shared/ui";

interface Props {
  templateId: number;
  activeVersion: number | null;
  active: ProductProfile;
  proposal: ProfileVersion | undefined;
  openFeedback: number;
  unsavedChanges: boolean;
  disabled: boolean;
  report: ProfileReport;
}

export function ProposalPanel({ templateId, activeVersion, active, proposal, openFeedback, unsavedChanges, disabled, report }: Props) {
  const refresh = useRefreshTemplateProfile();
  const propose = useProposeProfile();
  const reject = useRejectProfileVersion();
  const { activate } = useActivateVersion(templateId, report);
  const stale = proposal != null && proposal.base_version != null && proposal.base_version !== activeVersion;

  const run = async (action: () => Promise<unknown>, message: string) => {
    report({});
    try {
      await action();
      await refresh(templateId);
      report({ message });
    } catch (error) {
      report({ error: errorMessage(error) });
    }
  };

  return (
    <div className="space-y-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-medium">피드백으로 개선안 만들기</p>
          <p className="text-xs text-gray-500">
            이 템플릿의 확인 전 피드백 {openFeedback}건을 AI가 읽고 제품 규칙을 고친 개선안을 냅니다. 승인해야 쓰입니다. 규칙으로
            고칠 수 없는 피드백은 개발자 확인용으로 따로 적어 둡니다.
          </p>
        </div>
        <Button
          variant="primary"
          className="shrink-0"
          onClick={() =>
            run(
              () => propose.mutateAsync({ templateId }),
              "개선안을 만들었습니다. 아래에서 바뀐 점을 확인하고 승인하거나 거절하세요.",
            )
          }
          disabled={disabled || openFeedback === 0}
        >
          {propose.isPending ? "만드는 중…" : proposal ? "개선안 다시 만들기" : "개선안 만들기"}
        </Button>
      </div>

      {proposal && (
        <div className="space-y-3 rounded-lg bg-primary-soft/40 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium">
              개선안 v{proposal.version}
              <span className="ml-2 text-xs font-normal text-gray-500">
                {proposal.created_by} · {formatVersionDate(proposal.created_at)} · 피드백 {proposal.feedback_ids.length}건 반영
              </span>
            </p>
            <div className="flex gap-2">
              <Button
                onClick={() =>
                  run(
                    () => reject.mutateAsync({ templateId, version: proposal.version }),
                    `개선안 v${proposal.version}을 거절했습니다.`,
                  )
                }
                disabled={disabled}
                className="px-3 py-1.5"
              >
                거절
              </Button>
              <Button
                variant="primary"
                onClick={() => activate(proposal, unsavedChanges)}
                disabled={disabled || stale}
                title={stale ? "개선안을 만든 뒤 규칙이 바뀌었습니다. 다시 만들어 주세요." : undefined}
                className="px-3 py-1.5"
              >
                승인
              </Button>
            </div>
          </div>
          {stale && (
            <p className="text-xs text-danger">
              이 개선안은 v{proposal.base_version}을 바탕으로 만들었는데, 그 뒤 v{activeVersion}이 쓰이고 있습니다. 승인하면 그 사이
              바뀐 내용이 사라지므로 &apos;개선안 다시 만들기&apos;를 눌러 주세요.
            </p>
          )}
          <pre className="whitespace-pre-wrap text-xs text-gray-700">{proposal.note}</pre>
          <ProfileDiff before={active} after={proposal.profile} />
        </div>
      )}
    </div>
  );
}
