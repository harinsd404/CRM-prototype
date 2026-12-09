"use client";

import { useState } from "react";
import {
  ProfileDiff,
  VERSION_SOURCE_LABELS,
  VERSION_STATUS_LABELS,
  formatVersionDate,
  useActivateVersion,
  type ProfileReport,
  type ProfileVersion,
} from "@/entities/profile";
import type { ProductProfile } from "@/shared/api/generated/model";

interface Props {
  templateId: number;
  versions: ProfileVersion[];
  active: ProductProfile;
  unsavedChanges: boolean;
  disabled: boolean;
  report: ProfileReport;
}

export function VersionHistory({ templateId, versions, active, unsavedChanges, disabled, report }: Props) {
  const [expanded, setExpanded] = useState<number | null>(null);
  const { activate } = useActivateVersion(templateId, report);
  return (
    <div>
      <p className="text-sm font-medium">버전 기록</p>
      {versions.length === 0 && (
        <p className="mt-2 text-xs text-gray-500">아직 저장된 버전이 없습니다 (기본 Fold 규칙 사용 중).</p>
      )}
      <ul className="mt-2 divide-y border-y">
        {versions.map((v) => (
          <li key={v.version} className="space-y-2 py-2.5">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              <span className="font-medium">v{v.version}</span>
              <span className={v.status === "active" ? "font-medium text-success" : "text-gray-500"}>
                {VERSION_STATUS_LABELS[v.status] ?? v.status}
              </span>
              <span className="text-gray-500">{VERSION_SOURCE_LABELS[v.source] ?? v.source}</span>
              <span className="text-gray-400">
                {v.created_by ?? "시스템"} · {formatVersionDate(v.created_at)}
              </span>
              <span className="ml-auto flex gap-3">
                {v.status !== "active" && (
                  <button
                    onClick={() => setExpanded(expanded === v.version ? null : v.version)}
                    className="text-gray-500 hover:text-gray-900"
                  >
                    {expanded === v.version ? "접기" : "지금과 차이 보기"}
                  </button>
                )}
                {v.status === "archived" && (
                  <button
                    onClick={() => activate(v, unsavedChanges)}
                    disabled={disabled}
                    className="text-primary hover:underline disabled:opacity-40"
                  >
                    이 버전으로 되돌리기
                  </button>
                )}
              </span>
            </div>
            {v.note && <pre className="whitespace-pre-wrap text-xs text-gray-600">{v.note}</pre>}
            {expanded === v.version && <ProfileDiff before={active} after={v.profile} />}
          </li>
        ))}
      </ul>
    </div>
  );
}
