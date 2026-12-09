"use client";

import { useIsMutating } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { diffProfiles, type ProfileReport } from "@/entities/profile";
import { ProposalPanel } from "@/features/approve-proposal";
import { ProfileDraftEditor } from "@/features/edit-profile";
import { VersionHistory } from "@/features/restore-profile-version";
import { useListFeedback } from "@/shared/api/generated/endpoints/feedback/feedback";
import { useDefaultProfile } from "@/shared/api/generated/endpoints/profiles/profiles";
import {
  useGetTemplate,
  useListProfileVersions,
  useListTemplates,
} from "@/shared/api/generated/endpoints/templates/templates";
import type { ProductProfile } from "@/shared/api/generated/model";
import { confirmLeave } from "@/shared/lib";
import { ErrorText, Spinner } from "@/shared/ui";

function Loading() {
  return (
    <div className="flex justify-center py-10">
      <Spinner className="h-5 w-5 text-gray-400" />
    </div>
  );
}

function TemplateProfileBody({ templateId }: { templateId: number }) {
  const template = useGetTemplate(templateId);
  const versions = useListProfileVersions(templateId);
  const fold = useDefaultProfile();
  const openFeedback = useListFeedback({ template_id: templateId, status: "open" });
  const busy = useIsMutating() > 0;
  const [draft, setDraft] = useState<{ key: string; value: ProductProfile } | null>(null);
  const [result, setResult] = useState<{ message?: string; error?: string }>({});
  const report: ProfileReport = setResult;

  const error = template.error ?? versions.error ?? fold.error;
  if (error) {
    return (
      <div className="text-sm text-danger">
        <ErrorText message={error.message} />
      </div>
    );
  }
  const active = template.data?.profile ?? fold.data;
  if (!template.data || !versions.data || !active) return <Loading />;

  const activeVersion = template.data.profile_version;
  const draftKey = `${templateId}:${activeVersion ?? "default"}`;
  const current = draft?.key === draftKey ? draft.value : active;
  const unsavedChanges = diffProfiles(active, current).length > 0;
  const proposal = versions.data.find((v) => v.status === "proposed");
  const shared = { templateId, active, disabled: busy, report };

  return (
    <>
      {result.message && <p className="rounded-lg bg-success-soft px-4 py-2.5 text-sm text-success">{result.message}</p>}
      {result.error && (
        <div className="text-sm text-danger">
          <ErrorText message={result.error} />
        </div>
      )}
      <ProposalPanel
        {...shared}
        activeVersion={activeVersion}
        proposal={proposal}
        openFeedback={openFeedback.data?.length ?? 0}
        unsavedChanges={unsavedChanges}
      />
      <ProfileDraftEditor
        {...shared}
        activeVersion={activeVersion}
        draft={current}
        onDraftChange={(value) => setDraft({ key: draftKey, value })}
      />
      <VersionHistory {...shared} versions={versions.data} unsavedChanges={unsavedChanges} />
    </>
  );
}

export function TemplateProfile({ templateId }: { templateId: number | null }) {
  const router = useRouter();
  const templates = useListTemplates();
  const selected = templateId ?? templates.data?.[0]?.id ?? null;

  const choose = async (id: number) => {
    if (await confirmLeave()) router.replace(`/templates?id=${id}`, { scroll: false });
  };

  return (
    <section className="space-y-5 rounded-xl border bg-white p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-semibold">템플릿 제품 규칙</h2>
          <p className="mt-1 text-sm text-gray-500">
            프롬프트의 제품별 블록을 항목 단위로 고칩니다. 공통 골격(역할·레이아웃·안전 규칙)은 코드에 있어 여기서 고치지
            않습니다. 저장하면 모든 사용자에게 바로 쓰이고, 예전 버전으로 언제든 되돌릴 수 있습니다.
          </p>
        </div>
        <select
          value={selected ?? ""}
          onChange={(e) => choose(Number(e.target.value))}
          aria-label="템플릿"
          className="rounded-lg border bg-white p-2 text-sm"
        >
          {templates.data?.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </div>
      {templates.error ? (
        <div className="text-sm text-danger">
          <ErrorText message={templates.error.message} />
        </div>
      ) : selected === null ? (
        templates.data ? (
          <p className="py-10 text-center text-sm text-gray-500">아직 템플릿이 없습니다.</p>
        ) : (
          <Loading />
        )
      ) : (
        <TemplateProfileBody key={selected} templateId={selected} />
      )}
    </section>
  );
}
