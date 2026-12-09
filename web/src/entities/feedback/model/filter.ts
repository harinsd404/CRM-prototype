import type { ListFeedbackParams } from "@/shared/api/generated/model";
import type { FeedbackSource, FeedbackStatus } from "./labels";

export interface FeedbackFilter {
  template: number | "none" | null;
  status: FeedbackStatus | null;
  source: FeedbackSource | null;
}

const STATUSES: FeedbackStatus[] = ["open", "applied", "dismissed"];
const SOURCES: FeedbackSource[] = ["manual", "regenerate", "revise"];

export function parseFeedbackFilter(get: (key: string) => string | null | undefined): FeedbackFilter {
  const template = get("template");
  const status = get("status");
  const source = get("source");
  return {
    template: template === "none" ? "none" : template && /^\d+$/.test(template) ? Number(template) : null,
    status: status === "all" ? null : STATUSES.find((s) => s === status) ?? "open",
    source: SOURCES.find((s) => s === source) ?? null,
  };
}

export function feedbackFilterSearch(filter: FeedbackFilter): string {
  const params = new URLSearchParams();
  if (filter.template !== null) params.set("template", String(filter.template));
  if (filter.status !== "open") params.set("status", filter.status ?? "all");
  if (filter.source) params.set("source", filter.source);
  return params.toString();
}

export function feedbackParams(filter: FeedbackFilter): ListFeedbackParams {
  const params: ListFeedbackParams = {};
  if (filter.template === "none") params.no_template = true;
  else if (filter.template !== null) params.template_id = filter.template;
  if (filter.status) params.status = filter.status;
  if (filter.source) params.source = filter.source;
  return params;
}

export function feedbackExportUrl(filter: FeedbackFilter): string {
  const params = new URLSearchParams();
  const api = feedbackParams(filter);
  if (api.no_template) params.set("no_template", "true");
  if (api.template_id != null) params.set("template_id", String(api.template_id));
  if (api.status) params.set("status", api.status);
  if (api.source) params.set("source", api.source);
  const query = params.toString();
  return `/api/feedback/export${query ? `?${query}` : ""}`;
}
