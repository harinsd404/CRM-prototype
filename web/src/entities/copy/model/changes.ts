import type { CopyOption, PodCopy } from "@/shared/api/generated/model";

export const copyChanged = (a: PodCopy, b: PodCopy | undefined) => !b || a.headline !== b.headline || a.body !== b.body;

export const countCopyChanges = (content: CopyOption, before: CopyOption) =>
  content.pods.filter((p) => copyChanged(p, before.pods.find((b) => b.pod === p.pod))).length;
