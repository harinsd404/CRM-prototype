"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { usePathname, useSearchParams } from "@/shared/lib";
import { useState } from "react";
import { STAGES, formatDate, newRunHref, runProgress } from "@/entities/run";
import { ArchiveRunButton, RenameRunForm } from "@/features/manage-run";
import { useListRuns } from "@/shared/api/generated/endpoints/runs/runs";
import type { RunSummary } from "@/shared/api/generated/model";
import { ErrorMessage, Spinner, buttonClass } from "@/shared/ui";

type Status = "all" | "working" | "done";
const fieldClass = "rounded-lg border bg-white px-2.5 py-1.5 text-sm";

function useFilters() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const set = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    const query = next.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };
  return {
    query: params.get("q") ?? "",
    product: params.get("product") ?? "",
    status: (params.get("status") ?? "all") as Status,
    archived: params.get("archived") === "1",
    set,
  };
}

function matches(run: RunSummary, words: string[]) {
  const text = [run.name, run.target_id, run.persona, run.product_name, run.mood].join(" ").toLowerCase();
  return words.every((word) => text.includes(word));
}

export function RunListTable() {
  const runs = useListRuns();
  const filters = useFilters();
  const [query, setQuery] = useState(filters.query);
  const [renaming, setRenaming] = useState<string | null>(null);

  const list = runs.data;
  const products = [...new Set(list?.map((run) => run.product_name).filter(Boolean))];
  const archivedCount = list?.filter((run) => run.archived).length ?? 0;
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown =
    list?.filter((run) => {
      if (run.archived !== filters.archived) return false;
      if (filters.product && run.product_name !== filters.product) return false;
      const { finished } = runProgress(run);
      if (filters.status === "done" && !finished) return false;
      if (filters.status === "working" && finished) return false;
      return matches(run, words);
    }) ?? [];
  const filtering = words.length > 0 || filters.product !== "" || filters.status !== "all";

  return (
    <section className="rounded-xl border bg-white p-6">
      <div className="flex items-center justify-between gap-4">
        <h2 className="font-semibold">{filters.archived ? "보관한 작업" : "내 작업"}</h2>
        <Link href={newRunHref()} className={buttonClass("primary")}>
          새로 만들기
        </Link>
      </div>

      {list && list.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onBlur={() => filters.set("q", query.trim() || null)}
            placeholder="이름·페르소나·제품·타겟 검색"
            aria-label="작업 검색"
            className={`${fieldClass} min-w-0 flex-1`}
          />
          {products.length > 1 && (
            <select
              value={filters.product}
              onChange={(e) => filters.set("product", e.target.value || null)}
              aria-label="제품"
              className={fieldClass}
            >
              <option value="">모든 제품</option>
              {products.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          )}
          <select
            value={filters.status}
            onChange={(e) => filters.set("status", e.target.value === "all" ? null : e.target.value)}
            aria-label="진행 상태"
            className={fieldClass}
          >
            <option value="all">모든 상태</option>
            <option value="working">진행 중</option>
            <option value="done">완성</option>
          </select>
          {(archivedCount > 0 || filters.archived) && (
            <button
              onClick={() => filters.set("archived", filters.archived ? null : "1")}
              className="rounded-lg px-2.5 py-1.5 text-sm text-gray-500 hover:bg-gray-100 hover:text-gray-900"
            >
              {filters.archived ? "← 내 작업" : `보관함 (${archivedCount})`}
            </button>
          )}
        </div>
      )}

      {runs.error && <ErrorMessage message={runs.error.message} onClose={() => null} onRetry={() => runs.refetch()} />}
      {runs.isPending && (
        <div className="flex justify-center py-10">
          <Spinner className="h-5 w-5 text-gray-400" />
        </div>
      )}
      {list?.length === 0 && <p className="py-10 text-center text-sm text-gray-500">아직 만든 시안이 없습니다.</p>}
      {list && list.length > 0 && shown.length === 0 && (
        <p className="py-10 text-center text-sm text-gray-500">
          {filtering ? "조건에 맞는 작업이 없습니다." : filters.archived ? "보관한 작업이 없습니다." : "모든 작업을 보관했습니다."}
        </p>
      )}

      {shown.length > 0 && (
        <ul className="mt-4 divide-y">
          {shown.map((run) => {
            const { done, finished, label } = runProgress(run);
            return (
              <li key={run.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                {renaming === run.id ? (
                  <RenameRunForm run={run} onDone={() => setRenaming(null)} />
                ) : (
                  <Link href={`/runs/${run.id}`} className="min-w-0 flex-1 text-left">
                    <p className="truncate text-sm font-medium hover:text-primary">
                      <span className="mr-1.5 text-gray-500">{run.target_id}</span>
                      {run.name ?? run.persona}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-gray-500">
                      {run.name && `${run.persona} · `}
                      {run.product_name} · {run.mood} · 수정 {formatDate(run.updated_at)}
                    </p>
                  </Link>
                )}
                <div className="flex items-center gap-2" title={label}>
                  <div className="flex gap-0.5">
                    {STAGES.map((stage, i) => (
                      <span key={stage} className={`h-1.5 w-5 rounded-full ${i < done ? "bg-primary" : "bg-gray-250"}`} />
                    ))}
                  </div>
                  <span className={`min-w-20 whitespace-nowrap text-xs ${finished ? "font-medium text-primary" : "text-gray-500"}`}>
                    {label}
                  </span>
                </div>
                <div className="flex gap-3 text-sm">
                  <Link href={`/runs/${run.id}`} className="text-primary hover:underline">
                    이어서 만들기
                  </Link>
                  <Link
                    href={newRunHref({ runId: run.id, keepPersona: false })}
                    title="제품 정보·Pod 스펙·사진은 그대로 두고 페르소나만 새로 적습니다"
                    className="text-gray-500 hover:text-gray-900"
                  >
                    이 입력으로 새로 만들기
                  </Link>
                  <button onClick={() => setRenaming(run.id)} className="text-gray-500 hover:text-gray-900">
                    이름
                  </button>
                  <ArchiveRunButton run={run} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
