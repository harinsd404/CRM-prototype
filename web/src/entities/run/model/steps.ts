import type {
  CopyOption,
  CopySlot,
  ImageOption,
  ImageSlot,
  Job,
  PodOption,
  PodSlot,
  RunState,
} from "@/shared/api/generated/model";

export type StepName = "pod" | "copy" | "image";

export const STEP_ORDER: StepName[] = ["pod", "copy", "image"];

export const STAGE_NAMES = { pod: "Pod 순서·레이아웃", copy: "카피", image: "이미지", render: "최종 시안" } as const;
export type Stage = keyof typeof STAGE_NAMES;
const STAGE_NUMBERS: Record<Stage, string> = { pod: "①", copy: "②", image: "③", render: "④" };
export const stageLabel = (stage: Stage) => `${STAGE_NUMBERS[stage]} ${STAGE_NAMES[stage]}`;

export const STEP_LABELS: Record<StepName, string> = {
  pod: stageLabel("pod"),
  copy: stageLabel("copy"),
  image: stageLabel("image"),
};

export const MAIN_SLOT = "main";

export interface StepContents {
  pod: PodOption;
  copy: CopyOption;
  image: ImageOption;
}

export interface StepSlots {
  pod: PodSlot;
  copy: CopySlot;
  image: ImageSlot;
}

export type SlotOf<S extends StepName> = StepSlots[S];
export type OptionOf<S extends StepName> = SlotOf<S>["options"][number];

export function slotOf<S extends StepName>(run: RunState, step: S, slot: string = MAIN_SLOT): SlotOf<S> | null {
  return ((run.steps[step].slots as Record<string, SlotOf<S>>)[slot] ?? null) as SlotOf<S> | null;
}

export function selectedOption<S extends StepName>(run: RunState, step: S, slot: string = MAIN_SLOT): OptionOf<S> | null {
  const state = slotOf(run, step, slot);
  if (state?.selected == null) return null;
  return ((state.edited ?? state.options[state.selected]) as OptionOf<S> | undefined) ?? null;
}

export function selectedPodOrder(run: RunState): string[] {
  return selectedOption(run, "pod")?.content.items.map((item) => item.pod) ?? [];
}

export function isStepComplete(run: RunState, step: StepName): boolean {
  const slots = run.steps[step].slots;
  const values = Object.values(slots);
  const allSelected = values.length > 0 && values.every((slot) => slot.selected !== null);
  if (step === "image") return allSelected && selectedPodOrder(run).every((pod) => pod in slots);
  return allSelected;
}

export const currentStep = (run: RunState) => STEP_ORDER.find((step) => !isStepComplete(run, step)) ?? null;

export function runningJob(run: RunState): Job | null {
  return run.job && !run.job.error ? run.job : null;
}

export function laterStepsHaveWork(run: RunState, step: StepName) {
  const later = STEP_ORDER.slice(STEP_ORDER.indexOf(step) + 1);
  return later.some((s) => Object.keys(run.steps[s].slots).length > 0) || run.html !== null;
}
