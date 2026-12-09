import type { RunSummary } from "@/shared/api/generated/model";
import { formatDateTime } from "@/shared/lib";
import { STAGE_NAMES } from "./steps";

export const STAGES = Object.values(STAGE_NAMES);

export function runProgress(run: Pick<RunSummary, "completed_steps" | "has_html">) {
  const done = run.completed_steps.length + (run.has_html ? 1 : 0);
  return { done, finished: done === STAGES.length, label: done === STAGES.length ? "완성" : `${STAGES[done]} 단계` };
}

export const formatDate = formatDateTime;
