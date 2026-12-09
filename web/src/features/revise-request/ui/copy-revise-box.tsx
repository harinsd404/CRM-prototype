"use client";

import { useState } from "react";
import type { CopyOption } from "@/shared/api/generated/model";
import { PencilIcon, RequestBox } from "@/shared/ui";

interface Props {
  content: CopyOption;
  busy: boolean;
  disabled: boolean;
  onSubmit: (pods: string[], request: string) => Promise<boolean>;
}

export function CopyReviseBox({ content, busy, disabled, onSubmit }: Props) {
  const [chosen, setChosen] = useState<string[]>([]);
  const targets = content.pods.filter((p) => chosen.includes(p.pod));
  const all = targets.length === content.pods.length;
  const toggle = (pod: string) => setChosen((prev) => (prev.includes(pod) ? prev.filter((p) => p !== pod) : [...prev, pod]));
  const chip = (active: boolean) =>
    `rounded-full border px-3 py-1 text-xs disabled:opacity-40 ${
      active ? "border-primary bg-primary-soft font-semibold text-primary-pressed" : "bg-white hover:bg-gray-100"
    }`;

  return (
    <div className="mt-5 rounded-lg border p-4">
      <p className="flex items-center gap-1.5 text-sm font-semibold text-ink">
        <PencilIcon className="h-4 w-4 text-primary" />
        카피 수정 요청
      </p>
      <p className="mt-1 text-xs text-gray-500">
        고칠 Pod를 여러 개 고르거나 &quot;전체&quot;를 고르고 요청을 쓰면, AI가 고른 Pod 카피만 다시 씁니다.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <button onClick={() => setChosen(all ? [] : content.pods.map((p) => p.pod))} disabled={disabled} className={chip(all)}>
          전체
        </button>
        <span className="mx-1 h-4 w-px bg-gray-300" />
        {content.pods.map((p) => (
          <button key={p.pod} onClick={() => toggle(p.pod)} disabled={disabled} className={chip(chosen.includes(p.pod))}>
            {chosen.includes(p.pod) && "✓ "}
            {p.pod}
          </button>
        ))}
      </div>
      {targets.length > 0 && (
        <div className="mt-3 space-y-2">
          <ul className="space-y-1.5 rounded-md bg-gray-100 p-3 text-sm">
            {targets.map((p) => (
              <li key={p.pod}>
                <span className="mr-2 text-xs font-semibold text-primary">{p.pod}</span>
                <span className="font-semibold">{p.headline}</span>
                <p className="text-gray-700">{p.body}</p>
              </li>
            ))}
          </ul>
          <RequestBox
            placeholder="예: 헤드카피를 더 짧고 강하게, 수치를 앞에 두기, 바디에 사용 장면 넣기"
            submitLabel={all ? "전체 카피 수정" : `${targets.length}개 Pod 카피 수정`}
            busy={busy}
            disabled={disabled}
            onSubmit={async (request) => {
              if (await onSubmit(targets.map((p) => p.pod), request)) setChosen([]);
            }}
            onCancel={() => setChosen([])}
          />
        </div>
      )}
    </div>
  );
}
