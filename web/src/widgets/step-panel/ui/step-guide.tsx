import { STEP_LABELS, STEP_ORDER, isStepComplete, selectedPodOrder, stageLabel, type StepName } from "@/entities/run";
import type { RunState } from "@/shared/api/generated/model";

const FIRST_GUIDE: Record<StepName, string> = {
  pod: "입력한 타겟과 스펙을 보고 AI가 Pod 순서·레이아웃을 방향이 다른 3안으로 만듭니다.",
  copy: "고른 Pod 순서에 맞춰 모든 Pod의 카피를 3안으로 만듭니다.",
  image: "Pod마다 이미지 3안을 만듭니다. 다 만든 이미지부터 한 장씩 바로 나타납니다.",
};

interface Props {
  step: StepName;
  run: RunState;
  locked: boolean;
  generatedCount: number;
}

export function StepGuide({ step, run, locked, generatedCount }: Props) {
  let text: string;
  let next: { href: string; label: string } | null = null;
  if (locked) text = "앞 단계에서 안을 먼저 선택하세요.";
  else if (generatedCount === 0) text = FIRST_GUIDE[step];
  else if (!isStepComplete(run, step)) {
    if (step === "image") {
      const pods = selectedPodOrder(run);
      const chosen = pods.filter((pod) => run.steps.image.slots[pod]?.selected != null).length;
      text = `Pod마다 이미지를 한 장씩 클릭해 고르세요. (${chosen}/${pods.length} 선택) 마음에 들지 않으면 이미지 아래 "수정 요청"을 써 보세요.`;
    } else text = "마음에 드는 안을 클릭해 고르세요. 고른 안이 다음 단계의 입력이 됩니다.";
  } else {
    const nextStep = STEP_ORDER[STEP_ORDER.indexOf(step) + 1];
    text =
      step === "image"
        ? "모든 Pod를 골랐습니다. ④에서 시안을 조립하세요."
        : "선택을 마쳤습니다. 아래에서 직접 고치거나 AI에게 수정을 요청해도 뒤 단계 결과는 그대로 남습니다.";
    next = nextStep
      ? { href: `#step-${nextStep}`, label: `${STEP_LABELS[nextStep]}로 이동` }
      : { href: "#step-render", label: `${stageLabel("render")}으로 이동` };
  }
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gray-500">
      <p>{text}</p>
      {next && (
        <a href={next.href} className="font-semibold text-primary hover:text-primary-pressed">
          {next.label} ↓
        </a>
      )}
    </div>
  );
}
