export function newRunHref(from?: { runId: string; keepPersona: boolean }) {
  if (!from) return "/runs/new";
  return `/runs/new?from=${encodeURIComponent(from.runId)}${from.keepPersona ? "" : "&persona=clear"}`;
}
