"use client";

import { useEffect, useRef } from "react";
import { STEP_ORDER, currentStep, isStepComplete, useRun } from "@/entities/run";
import { ErrorMessage, Spinner } from "@/shared/ui";
import { FeedbackPanel } from "@/widgets/feedback-panel";
import { PreviewPane } from "@/widgets/preview-pane";
import { RunFooter } from "@/widgets/run-footer";
import { RunSummaryCard } from "./run-summary-card";
import { StepPanel } from "@/widgets/step-panel";
import { Stepper } from "@/widgets/stepper";

function useInitialScroll(ready: boolean, target: string | null) {
  const done = useRef(false);
  useEffect(() => {
    if (!ready || done.current) return;
    done.current = true;
    const element =
      (window.location.hash && document.querySelector(window.location.hash)) || (target ? document.getElementById(target) : null);
    element?.scrollIntoView({ behavior: "instant" });
  }, [ready, target]);
}

export function RunWorkspace({ runId }: { runId: string }) {
  const { data: run, error, refetch } = useRun(runId);
  const step = run ? currentStep(run) : null;
  useInitialScroll(run !== undefined, step && step !== STEP_ORDER[0] ? `step-${step}` : null);

  if (!run) {
    return error ? (
      <ErrorMessage message={error.message} onClose={() => null} onRetry={() => refetch()} />
    ) : (
      <div className="flex justify-center py-24">
        <Spinner className="h-6 w-6 text-gray-400" />
      </div>
    );
  }

  return (
    <>
      <div className="sticky top-[45px] z-10 border-b bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl justify-center px-6 py-3">
          <Stepper run={run} />
        </div>
      </div>
      <main className="mx-auto max-w-6xl space-y-6 px-6 pt-8 pb-28">
        <RunSummaryCard run={run} />
        {STEP_ORDER.map((name, i) => {
          const previous = STEP_ORDER[i - 1];
          return <StepPanel key={name} step={name} run={run} locked={previous !== undefined && !isStepComplete(run, previous)} />;
        })}
        <PreviewPane run={run} />
        <RunFooter run={run} />
        <FeedbackPanel key={run.id} run={run} />
      </main>
    </>
  );
}
