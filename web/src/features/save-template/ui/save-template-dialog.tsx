"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { getGetRunQueryKey, useSaveAsTemplate } from "@/shared/api/generated/endpoints/runs/runs";
import { getListTemplatesQueryKey, useListTemplates } from "@/shared/api/generated/endpoints/templates/templates";
import type { RunState } from "@/shared/api/generated/model";
import { Button, ErrorText, confirmAction } from "@/shared/ui";

interface Props {
  run: RunState;
  onClose: () => void;
  onSaved: (message: string) => void;
}

const fieldClass = "mt-1 w-full rounded-lg border bg-white p-2.5 text-sm";

export function SaveTemplateDialog({ run, onClose, onSaved }: Props) {
  const client = useQueryClient();
  const templates = useListTemplates();
  const [mode, setMode] = useState<"new" | "overwrite">(run.input.template_id != null ? "overwrite" : "new");
  const [name, setName] = useState(run.input.product_name);
  const [chosenId, setChosenId] = useState<number | null>(run.input.template_id ?? null);
  const targetId = chosenId ?? templates.data?.[0]?.id ?? null;
  const target = templates.data?.find((t) => t.id === targetId);
  const save = useSaveAsTemplate({
    mutation: {
      onSuccess: (saved) => {
        void client.invalidateQueries({ queryKey: getGetRunQueryKey(run.id) });
        void client.invalidateQueries({
          predicate: (query) => String(query.queryKey[0]).startsWith(getListTemplatesQueryKey()[0]),
        });
        onSaved(`'${saved.name}' 템플릿에 저장했습니다.`);
      },
    },
  });

  useEffect(() => {
    const close = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [onClose]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (
      mode === "overwrite" &&
      !(await confirmAction(`'${target?.name}' 템플릿을 이 실행의 내용으로 덮어씁니다. 모든 사용자에게 바뀝니다.`, {
        confirmLabel: "덮어쓰기",
        danger: true,
      }))
    )
      return;
    save.mutate({ runId: run.id, data: mode === "new" ? { template_id: null, name } : { template_id: targetId, name: null } });
  };

  const error = save.error?.message ?? templates.error?.message;
  const hasTemplates = (templates.data?.length ?? 0) > 0;

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center px-4">
      <button type="button" tabIndex={-1} aria-label="닫기" onClick={onClose} className="absolute inset-0 cursor-default bg-gray-900/40" />
      <form
        onSubmit={submit}
        role="dialog"
        aria-modal="true"
        aria-labelledby="save-template-title"
        className="relative w-full max-w-md space-y-4 rounded-xl bg-white p-6 shadow-xl"
      >
        <div>
          <h2 id="save-template-title" className="font-semibold">
            템플릿으로 저장
          </h2>
          <p className="mt-1 text-sm text-gray-500">
            제품명·컬러·이번에 쓴 Pod와 스펙·제품 사진을 저장합니다. 템플릿은 모든 사용자가 함께 씁니다. 페르소나는 저장하지
            않습니다.
          </p>
        </div>

        <div className="flex items-start gap-2">
          <input
            id="save-template-new"
            type="radio"
            checked={mode === "new"}
            onChange={() => setMode("new")}
            className="mt-3 accent-primary"
          />
          <label htmlFor="save-template-new" className="flex-1">
            <span className="text-sm font-medium">새 템플릿으로 저장</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              onFocus={() => setMode("new")}
              placeholder="템플릿 이름 (예: Galaxy Watch8)"
              aria-label="새 템플릿 이름"
              maxLength={100}
              className={fieldClass}
            />
          </label>
        </div>

        <div className="flex items-start gap-2">
          <input
            id="save-template-overwrite"
            type="radio"
            checked={mode === "overwrite"}
            onChange={() => setMode("overwrite")}
            disabled={!hasTemplates}
            className="mt-3 accent-primary"
          />
          <label htmlFor="save-template-overwrite" className="flex-1">
            <span className="text-sm font-medium">기존 템플릿 덮어쓰기</span>
            <select
              value={targetId ?? ""}
              onChange={(e) => setChosenId(Number(e.target.value))}
              onFocus={() => setMode("overwrite")}
              disabled={!hasTemplates}
              aria-label="덮어쓸 템플릿"
              className={fieldClass}
            >
              {templates.data?.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                  {t.id === run.input.template_id ? " (이 실행이 불러온 템플릿)" : ""}
                </option>
              ))}
            </select>
            {mode === "overwrite" && (
              <span className="mt-1 block text-xs text-gray-500">
                이번에 쓰지 않은 그 템플릿의 Pod는 지우지 않고 꺼진 채로 남깁니다.
              </span>
            )}
          </label>
        </div>

        {error && (
          <div className="text-sm text-danger">
            <ErrorText message={error} />
          </div>
        )}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>취소</Button>
          <Button
            type="submit"
            variant="primary"
            disabled={save.isPending || (mode === "new" ? !name.trim() : targetId == null)}
          >
            {save.isPending ? "저장 중…" : "저장"}
          </Button>
        </div>
      </form>
    </div>
  );
}
