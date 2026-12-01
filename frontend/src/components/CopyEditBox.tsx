import { useState } from "react";
import { useEditDraft } from "../hooks";
import { BODY_MAX, HEADLINE_MAX, type CopyContent } from "../types";
import { confirmAction } from "./ConfirmDialog";

interface Props {
  content: CopyContent;
  disabled: boolean;
  onSave: (edited: CopyContent) => void;
}

export function Count({ length, max }: { length: number; max: number }) {
  return (
    <span className={`text-xs ${length > max ? "font-semibold text-danger" : "text-gray-400"}`}>
      {length}/{max}
    </span>
  );
}

/** 선택한 카피안을 Pod별 헤드·바디 입력칸으로 고친다. 저장하면 백엔드가 같은 규칙으로 다시 검사한다. */
export default function CopyEditBox({ content, disabled, onSave }: Props) {
  const [open, setOpen] = useState(false);
  const draft = useEditDraft(content.pods, () => setOpen(false));
  const { value: pods, setValue: setPods, changed } = draft;
  const close = async () => {
    if (changed && !(await confirmAction("고친 카피를 버리고 닫을까요?", { confirmLabel: "버리고 닫기", danger: true }))) return;
    draft.reload();
    setOpen(false);
  };

  const update = (index: number, field: "headline" | "body", value: string) =>
    setPods((prev) => prev.map((p, i) => (i === index ? { ...p, [field]: value } : p)));

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="mt-4 text-sm text-gray-500 underline hover:text-gray-900">
        선택한 카피 직접 수정하기
      </button>
    );
  }

  return (
    <div className="mt-4 space-y-4 rounded-lg border bg-gray-50 p-4">
      {draft.outdated && <OutdatedNotice onReload={draft.reload} />}
      {pods.map((p, i) => (
        <div key={p.pod} className="space-y-1">
          <p className="text-xs font-semibold text-primary">{p.pod}</p>
          <div className="flex items-center gap-2">
            <input
              value={p.headline}
              onChange={(e) => update(i, "headline", e.target.value)}
              className="flex-1 rounded border bg-white px-2 py-1 text-sm font-semibold"
            />
            <Count length={p.headline.length} max={HEADLINE_MAX} />
          </div>
          <div className="flex items-start gap-2">
            <textarea
              value={p.body}
              onChange={(e) => update(i, "body", e.target.value)}
              rows={3}
              className="flex-1 rounded border bg-white px-2 py-1 text-sm"
            />
            <Count length={p.body.length} max={BODY_MAX} />
          </div>
        </div>
      ))}
      <div className="flex gap-2">
        <button
          onClick={() => onSave({ ...content, pods })}
          disabled={disabled || !changed}
          className="rounded-lg bg-primary hover:bg-primary-hover active:bg-primary-pressed px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
        >
          적용
        </button>
        <button onClick={close} className="rounded-lg border bg-white px-4 py-2 text-sm hover:bg-gray-100">
          닫기
        </button>
      </div>
    </div>
  );
}

export function OutdatedNotice({ onReload }: { onReload: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
      <p className="flex-1">고치는 동안 저장된 내용이 바뀌었습니다.</p>
      <button onClick={onReload} className="rounded-full border border-amber-300 bg-white px-3 py-1 hover:bg-amber-100">
        새 내용 불러오기
      </button>
    </div>
  );
}
