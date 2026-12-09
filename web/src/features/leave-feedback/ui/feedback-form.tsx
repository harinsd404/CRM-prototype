"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent, type Ref } from "react";
import { FEEDBACK_STEP_LABELS, type FeedbackStep } from "@/entities/feedback";
import { getRunFeedbackQueryKey, useAddFeedback } from "@/shared/api/generated/endpoints/feedback/feedback";
import type { RunState } from "@/shared/api/generated/model";
import { Button, ErrorText } from "@/shared/ui";

const fieldClass = "mt-1 w-full rounded-lg border bg-white p-2.5 text-sm";

interface Props {
  run: RunState;
  step: FeedbackStep;
  onStepChange: (step: FeedbackStep) => void;
  textRef?: Ref<HTMLTextAreaElement>;
}

export function FeedbackForm({ run, step, onStepChange, textRef }: Props) {
  const client = useQueryClient();
  const [pod, setPod] = useState("");
  const [content, setContent] = useState("");
  const add = useAddFeedback({
    mutation: {
      onSuccess: () => {
        setContent("");
        void client.invalidateQueries({ queryKey: getRunFeedbackQueryKey(run.id) });
      },
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    add.mutate({ runId: run.id, data: { step, pod: pod || null, content } });
  };

  return (
    <form onSubmit={submit} className="mt-4 space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="text-sm font-medium">단계</span>
          <select value={step} onChange={(e) => onStepChange(e.target.value as FeedbackStep)} className={fieldClass}>
            {Object.entries(FEEDBACK_STEP_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="text-sm font-medium">Pod (선택)</span>
          <select value={pod} onChange={(e) => setPod(e.target.value)} className={fieldClass}>
            <option value="">전체</option>
            {run.input.pods.map((p) => (
              <option key={p.name}>{p.name}</option>
            ))}
          </select>
        </label>
      </div>
      <textarea
        value={content}
        onChange={(e) => setContent(e.target.value)}
        rows={3}
        maxLength={1000}
        required
        ref={textRef}
        aria-label="피드백 내용"
        placeholder="예: 카메라 Pod 이미지에서 손 모양이 어색함 / 헤드카피가 모두 비슷한 구조"
        className={fieldClass}
      />
      {add.error && (
        <div className="text-sm text-danger">
          <ErrorText message={add.error.message} />
        </div>
      )}
      <Button type="submit" variant="primary" disabled={add.isPending || !content.trim()}>
        {add.isPending ? "남기는 중…" : "피드백 남기기"}
      </Button>
    </form>
  );
}
