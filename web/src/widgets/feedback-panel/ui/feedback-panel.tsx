"use client";

import { useEffect, useRef, useState } from "react";
import { FeedbackItem, type FeedbackStep } from "@/entities/feedback";
import { FeedbackForm, useDeleteRunFeedback } from "@/features/leave-feedback";
import { useRunFeedback } from "@/shared/api/generated/endpoints/feedback/feedback";
import type { RunState } from "@/shared/api/generated/model";
import { ErrorText, MessageIcon } from "@/shared/ui";

const SECTIONS: [string, FeedbackStep][] = [
  ["step-render", "result"],
  ["step-image", "image"],
  ["step-copy", "copy"],
  ["step-pod", "pod"],
];

function stepInView(): FeedbackStep | null {
  const line = window.innerHeight * 0.4;
  for (const [id, step] of SECTIONS) {
    const top = document.getElementById(id)?.getBoundingClientRect().top;
    if (top !== undefined && top <= line) return step;
  }
  return null;
}

export function FeedbackPanel({ run }: { run: RunState }) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<FeedbackStep>(run.html ? "result" : "copy");
  const textRef = useRef<HTMLTextAreaElement>(null);
  const feedback = useRunFeedback(run.id);
  const remove = useDeleteRunFeedback(run.id);
  const { refetch } = feedback;
  const settledAt = run.job && !run.job.error ? null : run.updated_at;

  useEffect(() => {
    if (settledAt) void refetch();
  }, [settledAt, refetch]);

  useEffect(() => {
    if (!open) return;
    textRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const toggle = () => {
    if (!open) setStep(stepInView() ?? (run.html ? "result" : "pod"));
    setOpen(!open);
  };

  const items = feedback.data;
  const manualCount = items?.filter((f) => f.source === "manual").length ?? 0;

  return (
    <>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className={`fixed bottom-6 right-6 z-40 flex items-center gap-2 rounded-full px-5 py-3 text-sm font-semibold shadow-lg transition ${
          open ? "bg-ink text-white" : "bg-primary text-white hover:bg-primary-hover"
        }`}
      >
        <MessageIcon className="h-4 w-4" />
        {open ? "피드백 닫기" : "피드백"}
        {!open && manualCount > 0 && <span className="rounded-full bg-white/25 px-1.5 text-xs">{manualCount}</span>}
      </button>

      {open && (
        <section
          role="dialog"
          aria-label="피드백"
          className="fixed bottom-24 right-6 z-40 max-h-[calc(100vh-8rem)] w-[min(440px,calc(100vw-3rem))] overflow-y-auto overscroll-contain rounded-xl border bg-white p-5 shadow-2xl"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">피드백</h2>
            <button type="button" onClick={() => setOpen(false)} className="text-gray-400 hover:text-gray-700" aria-label="피드백 닫기">
              ✕
            </button>
          </div>
          <p className="mt-1 text-xs text-gray-500">
            마음에 들지 않는 부분을 남기면 {run.input.template_id != null ? "이 제품 템플릿" : "템플릿 없음"}의 피드백으로 모여 프롬프트와
            로직을 고치는 데 씁니다. 다시 생성·수정 요청도 자동으로 쌓입니다.
          </p>

          <FeedbackForm run={run} step={step} onStepChange={setStep} textRef={textRef} />

          {feedback.error && (
            <div className="mt-3 text-sm text-danger">
              <ErrorText message={feedback.error.message} />
            </div>
          )}
          {items && items.length > 0 && (
            <ul className="mt-5 divide-y border-t">
              {items.map((f) => (
                <FeedbackItem key={f.id} feedback={f} onDelete={() => remove(f.id)} />
              ))}
            </ul>
          )}
        </section>
      )}
    </>
  );
}
