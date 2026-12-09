import type { Fields, PodRow } from "./form";

const DRAFT_KEY = "crm-input-draft";

export type ProfileSource = { kind: "template" } | { kind: "text"; text: string };

export type Draft = { fields: Fields; rows: PodRow[]; profileSource: ProfileSource; savedAt: number };

export function readDraft(): Draft | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    const draft = raw ? (JSON.parse(raw) as Draft) : null;
    if (draft && typeof draft.profileSource === "string") draft.profileSource = { kind: "text", text: draft.profileSource };
    return draft;
  } catch {
    return null;
  }
}

export function writeDraft(draft: Draft | null) {
  try {
    if (draft) localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    else localStorage.removeItem(DRAFT_KEY);
  } catch {
    return;
  }
}
