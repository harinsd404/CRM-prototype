"use client";

import { useState } from "react";
import {
  STEP_LABELS,
  isStepComplete,
  runningJob,
  selectedPodOrder,
  useJobFinished,
  type StepContents,
  type StepName,
} from "@/entities/run";
import { JobBanner, UndoBar } from "@/features/control-job";
import { confirmRegenerate, useGenerateStep, type GenerateTarget } from "@/features/generate-step";
import { useKeepImage } from "@/features/keep-image";
import { useReviseOption } from "@/features/revise-request";
import { useSelectOption } from "@/features/select-option";
import { errorMessage } from "@/shared/api";
import type { RunState } from "@/shared/api/generated/model";
import { CheckIcon, ErrorMessage, PendingCard, RefreshIcon, SparkleIcon, Spinner, buttonClass, showToast } from "@/shared/ui";
import { SlotView, type AnySlot } from "./slot-view";
import { StepGuide } from "./step-guide";

interface Props {
  step: StepName;
  run: RunState;
  locked: boolean;
}

type Failure = { message: string; retry?: () => void };
type Started = Record<string, { key: string; retry: () => void }>;

function isOnScreen(id: string) {
  const rect = document.getElementById(id)?.getBoundingClientRect();
  return rect !== undefined && rect.top < window.innerHeight && rect.bottom > 0;
}

export function StepPanel({ step, run, locked }: Props) {
  const slots = run.steps[step].slots as Record<string, AnySlot>;
  const job = runningJob(run);
  const stepJob = job?.step === step ? job : null;
  const { generate } = useGenerateStep(run.id, step);
  const { select } = useSelectOption(run.id, step);
  const { revise } = useReviseOption(run.id, step);
  const { keep } = useKeepImage(run.id);

  const [failure, setFailure] = useState<Failure | null>(null);
  const [starting, setStarting] = useState<string | null>(null);
  const [started, setStarted] = useState<Started>({});
  const [dismissedJob, setDismissedJob] = useState<string | null>(null);
  const [stoppedJob, setStoppedJob] = useState<string | null>(null);

  useJobFinished(run, (finished, failed) => {
    if (finished.step !== step || finished.id === stoppedJob || isOnScreen(`step-${step}`)) return;
    const what = `${STEP_LABELS[step]}${finished.slot ? ` · ${finished.slot}` : ""}`;
    const kind = finished.kind === "revise" ? "수정" : "생성";
    showToast(`${what} ${kind}${failed ? "에 실패했습니다." : "이 끝났습니다."}`, { label: "보기", href: `#step-${step}` });
  });

  const startJob = async (key: string, action: () => Promise<RunState>): Promise<boolean> => {
    const again = () => void startJob(key, action);
    setFailure(null);
    setStarting(key);
    try {
      const next = await action();
      const id = next.job?.id;
      if (id) setStarted((prev) => ({ ...prev, [id]: { key, retry: again } }));
      return true;
    } catch (error) {
      setFailure({ message: errorMessage(error), retry: again });
      return false;
    } finally {
      setStarting(null);
    }
  };

  const immediate = (action: () => Promise<unknown>) => {
    setFailure(null);
    action().catch((error) => setFailure({ message: errorMessage(error) }));
  };

  const multiSlot = step === "image";
  const pods = selectedPodOrder(run);
  const jobKey = (current: NonNullable<typeof stepJob>) =>
    current.slot ?? (current.slots && current.slots.length < pods.length ? "missing" : "all");
  const busyKey = starting ?? (stepJob ? (started[stepJob.id]?.key ?? jobKey(stepJob)) : null);
  const blocked = locked || job !== null || starting !== null;
  const selectDisabled = step !== "image" && (stepJob !== null || starting !== null);

  const slotNames = multiSlot ? pods : Object.keys(slots);
  const generatedCount = Object.keys(slots).length;
  const missingPods = multiSlot ? pods.filter((pod) => !slots[pod]) : [];
  const remaining = multiSlot && stepJob ? pods.filter((pod) => (slots[pod]?.pending ?? 0) > 0).length : 0;
  const busyLabel = remaining > 0 ? `생성 중 (남은 Pod ${remaining}개)` : "생성 중";

  const startGenerate = (key: string, target: GenerateTarget) => startJob(key, () => generate(target));
  const generateAll = async () => {
    if (await confirmRegenerate(run, step)) void startGenerate("all", {});
  };

  const failedJob = run.job?.error && run.job.step === step && run.job.id !== dismissedJob ? run.job : null;
  const undoPoint = !stepJob && run.undo?.step === step ? run.undo : null;
  const pendingAll = !multiSlot && busyKey === "all" && (starting === "all" || stepJob?.kind === "generate");

  return (
    <section id={`step-${step}`} className={`scroll-mt-32 rounded-xl border bg-white p-6 ${locked ? "opacity-50" : ""}`}>
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <h2 className="font-semibold text-ink">{STEP_LABELS[step]}</h2>
          {isStepComplete(run, step) && (
            <span className="flex items-center gap-1 rounded-full bg-primary-soft px-2 py-0.5 text-xs text-primary-pressed">
              <CheckIcon className="h-3 w-3" />
              선택 완료
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {generatedCount > 0 && missingPods.length > 0 && busyKey !== "all" && (
            <button
              onClick={() => void startGenerate("missing", { slots: missingPods })}
              disabled={blocked}
              className={buttonClass("primary")}
            >
              {busyKey === "missing" ? <Spinner /> : <SparkleIcon />}
              {busyKey === "missing" ? busyLabel : `남은 Pod 생성 (${missingPods.length}개)`}
            </button>
          )}
          {generatedCount === 0 ? (
            <button onClick={generateAll} disabled={blocked} className={buttonClass("primary")}>
              {busyKey === "all" ? <Spinner /> : <SparkleIcon />}
              {busyKey === "all" ? busyLabel : "안 생성"}
            </button>
          ) : (
            <button onClick={generateAll} disabled={blocked} className={buttonClass("secondary", "md", "px-3 py-1.5")}>
              {busyKey === "all" ? <Spinner /> : <RefreshIcon />}
              {busyKey === "all" ? busyLabel : multiSlot ? "전체 다시 생성" : "다시 생성"}
            </button>
          )}
        </div>
      </div>

      <StepGuide step={step} run={run} locked={locked} generatedCount={generatedCount} />
      {stepJob && <JobBanner runId={run.id} job={stepJob} onStopped={setStoppedJob} />}
      {undoPoint && <UndoBar runId={run.id} undo={undoPoint} disabled={blocked} />}
      {failedJob?.error && (
        <ErrorMessage
          message={failedJob.error}
          onClose={() => setDismissedJob(failedJob.id)}
          onRetry={started[failedJob.id]?.retry}
        />
      )}
      {failure && <ErrorMessage message={failure.message} onClose={() => setFailure(null)} onRetry={failure.retry} />}
      {pendingAll && (
        <div className="mt-4 grid gap-4 md:grid-cols-3">
          {Array.from({ length: 3 }, (_, i) => (
            <PendingCard key={i} label={`${i + 1}안 쓰는 중 (${step === "copy" ? "30~60초" : "10~20초"})`} />
          ))}
        </div>
      )}

      {!locked &&
        slotNames.map((slotName, i) => {
          const slot = slots[slotName] ?? null;
          const generating =
            starting === slotName ||
            (stepJob !== null && (stepJob.slot === slotName || (stepJob.kind === "generate" && (slot?.pending ?? 0) > 0)));
          return (
            <SlotView
              key={slotName}
              step={step}
              slotName={slotName}
              title={multiSlot ? `${i + 1}. ${slotName}` : null}
              slot={slot}
              busyKey={busyKey}
              blocked={blocked}
              selectDisabled={selectDisabled}
              generating={generating}
              onGenerate={
                multiSlot
                  ? async (feedback) => {
                      if (slot && !(await confirmRegenerate(run, step))) return false;
                      return startGenerate(slotName, { slot: slotName, feedback });
                    }
                  : null
              }
              onSelect={(index, edited?: StepContents[StepName]) =>
                immediate(() => select(slotName, index, edited as StepContents[typeof step]))
              }
              onRevise={(index, request, pods) =>
                startJob(multiSlot ? `${slotName}#${index}` : slotName, () =>
                  revise({ slot: slotName, index, request, pods: pods ?? [] }),
                )
              }
              onKeep={() => immediate(() => keep(slotName))}
            />
          );
        })}
    </section>
  );
}
