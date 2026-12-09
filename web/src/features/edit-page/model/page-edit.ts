import { fullAdjust, sameAdjust, type Adjust } from "@/entities/image";
import { selectedOption } from "@/entities/run";
import type { PageEdit, PodPlanItem, RunState } from "@/shared/api/generated/model";

export type Text = { headline: string; body: string };

export interface PageDraft {
  items: PodPlanItem[] | null;
  texts: Record<string, Text>;
  images: Record<string, number>;
  adjusts: Record<string, Adjust>;
}

export const EMPTY_DRAFT: PageDraft = { items: null, texts: {}, images: {}, adjusts: {} };

export const savedAdjust = (run: RunState, url: string): Adjust => fullAdjust(run.image_adjust[url]);

export function moveItem<T>(items: T[], from: number, to: number): T[] {
  const next = [...items];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

export function diffPage(run: RunState, draft: PageDraft) {
  const baseItems = selectedOption(run, "pod")?.content.items ?? [];
  const copy = selectedOption(run, "copy");
  const edit: PageEdit = {};
  if (draft.items && JSON.stringify(draft.items) !== JSON.stringify(baseItems)) edit.items = draft.items;
  const texts = Object.fromEntries(
    Object.entries(draft.texts).filter(([pod, text]) => {
      const saved = copy?.content.pods.find((p) => p.pod === pod);
      return saved && (saved.headline !== text.headline || saved.body !== text.body);
    }),
  );
  if (Object.keys(texts).length) edit.copy = texts;
  const images = Object.fromEntries(
    Object.entries(draft.images).filter(([pod, index]) => run.steps.image.slots[pod]?.selected !== index),
  );
  if (Object.keys(images).length) edit.images = images;
  const adjusts = Object.fromEntries(
    Object.entries(draft.adjusts).filter(([url, adjust]) => !sameAdjust(adjust, savedAdjust(run, url))),
  );
  if (Object.keys(adjusts).length) edit.adjust = adjusts;
  const count = (edit.items ? 1 : 0) + Object.keys(texts).length + Object.keys(images).length + Object.keys(adjusts).length;
  return { edit, texts, images, adjusts, count, baseItems };
}
