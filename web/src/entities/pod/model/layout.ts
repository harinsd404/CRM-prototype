import type { ImageBriefRatio, PodPlanItemLayout } from "@/shared/api/generated/model";

export type Layout = PodPlanItemLayout;

export const LAYOUTS: Layout[] = ["L1", "L2", "L3", "L4", "L5"];

export const LAYOUT_LABELS: Record<Layout, string> = {
  L1: "텍스트 위 · 풀폭 이미지",
  L2: "풀폭 이미지 · 텍스트 아래",
  L3: "풀블리드 + 텍스트 오버레이",
  L4: "둥근 이미지 카드",
  L5: "좌 텍스트 · 우 이미지",
};

export const LAYOUT_SHORT: Record<Layout, string> = {
  L1: "텍스트 위",
  L2: "텍스트 아래",
  L3: "오버레이",
  L4: "카드",
  L5: "좌우",
};

export const LAYOUT_RATIOS: Record<Layout, ImageBriefRatio[]> = {
  L1: ["16:9", "4:3"],
  L2: ["16:9", "4:3"],
  L3: ["16:9"],
  L4: ["4:3", "1:1"],
  L5: ["4:3", "1:1"],
};

export const MAX_PODS = 10;
export const POD_NAME_MAX = 10;
