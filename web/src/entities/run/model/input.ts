import type { RunInputMood } from "@/shared/api/generated/model";

export type Mood = RunInputMood;

export const MOODS: Mood[] = ["HOT", "WARM", "COLD"];

export const MOOD_LABELS: Record<Mood, { name: string; guide: string }> = {
  HOT: { name: "몰입·강렬", guide: "저녁·밤 장면, 네온 포인트 조명, 깊은 그림자와 강한 대비" },
  WARM: { name: "감성·부드러움", guide: "낮의 부드러운 자연광, 크림·파스텔 톤, 은은한 그림자" },
  COLD: { name: "차분·신뢰", guide: "고르고 밝은 빛, 흰색·회색·차콜의 정돈된 공간" },
};

export const MAX_EXTRA_PRODUCT_IMAGES = 5;
