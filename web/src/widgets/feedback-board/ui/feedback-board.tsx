"use client";

import { useRouter } from "next/navigation";
import {
  FEEDBACK_SOURCE_LABELS,
  FEEDBACK_STATUS_LABELS,
  FeedbackItem,
  feedbackExportUrl,
  feedbackFilterSearch,
  feedbackParams,
  parseFeedbackFilter,
  type FeedbackFilter,
  type FeedbackSource,
  type FeedbackStatus,
} from "@/entities/feedback";
import { useFeedbackActions } from "@/features/update-feedback-status";
import { withBase } from "@/shared/api";
import { useListFeedback } from "@/shared/api/generated/endpoints/feedback/feedback";
import { useListTemplates } from "@/shared/api/generated/endpoints/templates/templates";
import { usePathname, useSearchParams } from "@/shared/lib";
import { ErrorText, Spinner } from "@/shared/ui";

const selectClass = "rounded-lg border bg-white p-2 text-sm";

function useFilter() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const filter = parseFeedbackFilter((key) => params.get(key));
  const set = (next: FeedbackFilter) => {
    const query = feedbackFilterSearch(next);
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };
  return { filter, set };
}

export function FeedbackBoard() {
  const { filter, set } = useFilter();
  const templates = useListTemplates();
  const feedback = useListFeedback(feedbackParams(filter));
  const { setStatus, remove } = useFeedbackActions();
  const items = feedback.data;
  const error = feedback.error ?? templates.error;

  return (
    <section className="rounded-xl border bg-white p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold">피드백 모아 보기</h2>
          <p className="mt-1 text-sm text-gray-500">모든 사용자가 남긴 피드백입니다. 확인한 뒤 반영함 또는 보류로 표시하세요.</p>
        </div>
        <a href={withBase(feedbackExportUrl(filter))} className="text-sm text-primary hover:underline">
          CSV로 내려받기
        </a>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        <select
          value={filter.template ?? ""}
          onChange={(e) => {
            const value = e.target.value;
            set({ ...filter, template: value === "" ? null : value === "none" ? "none" : Number(value) });
          }}
          aria-label="템플릿"
          className={selectClass}
        >
          <option value="">모든 템플릿</option>
          {templates.data?.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
          <option value="none">템플릿 없음</option>
        </select>
        <select
          value={filter.status ?? ""}
          onChange={(e) => set({ ...filter, status: (e.target.value || null) as FeedbackStatus | null })}
          aria-label="상태"
          className={selectClass}
        >
          <option value="">모든 상태</option>
          {Object.entries(FEEDBACK_STATUS_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <select
          value={filter.source ?? ""}
          onChange={(e) => set({ ...filter, source: (e.target.value || null) as FeedbackSource | null })}
          aria-label="종류"
          className={selectClass}
        >
          <option value="">모든 종류</option>
          {Object.entries(FEEDBACK_SOURCE_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>

      {error && (
        <div className="mt-4 text-sm text-danger">
          <ErrorText message={error.message} />
        </div>
      )}
      {feedback.isPending && (
        <div className="flex justify-center py-10">
          <Spinner className="h-5 w-5 text-gray-400" />
        </div>
      )}
      {items?.length === 0 && <p className="py-10 text-center text-sm text-gray-500">조건에 맞는 피드백이 없습니다.</p>}
      {items && items.length > 0 && (
        <>
          <p className="mt-4 text-xs text-gray-500">{items.length}건</p>
          <ul className="divide-y">
            {items.map((f) => (
              <FeedbackItem
                key={f.id}
                feedback={f}
                showRun
                onStatus={(status) => setStatus(f.id, status)}
                onDelete={() => remove(f.id)}
                runHref={f.mine ? `/runs/${f.run_id}` : undefined}
              />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
