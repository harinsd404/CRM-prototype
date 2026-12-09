"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { newRunHref } from "@/entities/run";
import { SaveTemplateDialog } from "@/features/save-template";
import { withBase } from "@/shared/api";
import type { RunState } from "@/shared/api/generated/model";
import { confirmLeave } from "@/shared/lib";
import { Button, buttonClass } from "@/shared/ui";

const downloadUrl = (run: RunState) => withBase(`/api/runs/${run.id}/download?v=${encodeURIComponent(run.updated_at)}`);

export function RunFooter({ run }: { run: RunState }) {
  const router = useRouter();
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const startNew = async () => {
    const ok = await confirmLeave({
      message: "입력 화면으로 돌아갑니다. 지금 입력값은 그대로 채워 둡니다.",
      confirmLabel: "새로 만들기",
    });
    if (ok) router.push(newRunHref({ runId: run.id, keepPersona: true }));
  };

  return (
    <footer className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white p-5">
      <p className="text-sm text-gray-500">
        {run.html
          ? "완성된 시안을 HTML·이미지·폰트·html_input.json 묶음(ZIP)으로 내려받습니다."
          : "④에서 시안을 조립하면 내려받을 수 있습니다. 진행 상황은 자동으로 저장됩니다."}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {notice && <span className="text-sm text-success">{notice}</span>}
        <Button
          onClick={() => {
            setNotice(null);
            setSavingTemplate(true);
          }}
          title="제품명·컬러·Pod·제품 사진을 다음에 불러올 수 있게 저장합니다"
        >
          템플릿으로 저장
        </Button>
        <Button onClick={startNew}>이 입력으로 새로 만들기</Button>
        {run.html ? (
          <a href={downloadUrl(run)} download className={buttonClass("primary")}>
            ZIP 내려받기
          </a>
        ) : (
          <Button variant="primary" disabled>
            ZIP 내려받기
          </Button>
        )}
      </div>
      {savingTemplate && (
        <SaveTemplateDialog
          run={run}
          onClose={() => setSavingTemplate(false)}
          onSaved={(message) => {
            setSavingTemplate(false);
            setNotice(message);
          }}
        />
      )}
    </footer>
  );
}
