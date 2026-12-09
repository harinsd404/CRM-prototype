import type { PodOption } from "@/shared/api/generated/model";

type PodItem = PodOption["items"][number];

export const podChanged = (item: PodItem, i: number, before: PodOption) =>
  before.items[i]?.pod !== item.pod || before.items[i]?.layout !== item.layout;

export const countPodChanges = (content: PodOption, before: PodOption) =>
  content.items.filter((item, i) => podChanged(item, i, before)).length;
