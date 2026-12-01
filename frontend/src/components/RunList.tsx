import { useEffect, useState } from "react";
import { api } from "../api";
import { STAGE_NAMES, type RunInput, type RunSummary } from "../types";
import { Spinner } from "./icons";
import ErrorMessage from "./ErrorMessage";
import { notifyUndo } from "./UndoToast";

interface Props {
  onOpen: (runId: string) => void; // 이어서 만들기
  onNew: (input: RunInput | null) => void; // 새로 만들기 (input을 주면 그 입력을 채워 둔다)
}

const STAGES = Object.values(STAGE_NAMES);

function progress(run: RunSummary) {
  const done = run.completed_steps.length + (run.has_html ? 1 : 0);
  return { done, label: done === STAGES.length ? "완성" : `${STAGES[done]} 단계` };
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

type Status = "all" | "working" | "done";
const fieldClass = "rounded-lg border bg-white px-2.5 py-1.5 text-sm";

/** 내가 만든 실행 목록. 눌러서 이어서 만들거나, 같은 입력으로 (페르소나만 바꿔) 새로 만들 수 있다. */
export default function RunList({ onOpen, onNew }: Props) {
  const [runs, setRuns] = useState<RunSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [product, setProduct] = useState("");
  const [status, setStatus] = useState<Status>("all");
  const [showArchived, setShowArchived] = useState(false);
  const [renaming, setRenaming] = useState<{ id: string; value: string } | null>(null);

  const load = () => {
    setError(null);
    api.listRuns().then(setRuns, (e: Error) => setError(e.message));
  };
  useEffect(load, []);

  const update = async (run: RunSummary, body: { name?: string | null; archived?: boolean }) => {
    try {
      const saved = await api.updateRun(run.id, body);
      setRuns(
        (prev) =>
          prev?.map((r) => (r.id === run.id ? { ...r, name: saved.name ?? null, archived: !!saved.archived } : r)) ?? null,
      );
      return true;
    } catch (err) {
      setError((err as Error).message);
      return false;
    }
  };
  const archive = async (run: RunSummary, archived: boolean) => {
    if (!(await update(run, { archived }))) return;
    notifyUndo(archived ? "작업을 보관함으로 옮겼습니다." : "작업을 보관함에서 꺼냈습니다.", () =>
      update(run, { archived: !archived }),
    );
  };
  const rename = async () => {
    if (!renaming) return;
    const run = runs?.find((r) => r.id === renaming.id);
    if (run && (await update(run, { name: renaming.value }))) setRenaming(null);
  };

  const products = [...new Set(runs?.map((run) => run.product_name).filter(Boolean))];
  const archivedCount = runs?.filter((run) => run.archived).length ?? 0;
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown =
    runs?.filter((run) => {
      if (run.archived !== showArchived) return false;
      if (product && run.product_name !== product) return false;
      const finished = progress(run).done === STAGES.length;
      if (status === "done" && !finished) return false;
      if (status === "working" && finished) return false;
      const text = [run.name, run.target_id, run.persona, run.product_name, run.mood].join(" ").toLowerCase();
      return words.every((word) => text.includes(word));
    }) ?? [];
  const filtering = words.length > 0 || product !== "" || status !== "all";

  return (
    <section className="rounded-xl border bg-white p-6">
      <div className="flex items-center justify-between gap-4">
        <h2 className="font-semibold">{showArchived ? "보관한 작업" : "내 작업"}</h2>
        <button
          onClick={() => onNew(null)}
          className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-hover active:bg-primary-pressed"
        >
          새로 만들기
        </button>
      </div>

      {runs && runs.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="이름·페르소나·제품·타겟 검색"
            aria-label="작업 검색"
            className={`${fieldClass} min-w-0 flex-1`}
          />
          {products.length > 1 && (
            <select value={product} onChange={(e) => setProduct(e.target.value)} aria-label="제품" className={fieldClass}>
              <option value="">모든 제품</option>
              {products.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          )}
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as Status)}
            aria-label="진행 상태"
            className={fieldClass}
          >
            <option value="all">모든 상태</option>
            <option value="working">진행 중</option>
            <option value="done">완성</option>
          </select>
          {(archivedCount > 0 || showArchived) && (
            <button
              onClick={() => setShowArchived(!showArchived)}
              className="rounded-lg px-2.5 py-1.5 text-sm text-gray-500 hover:bg-gray-100 hover:text-gray-900"
            >
              {showArchived ? "← 내 작업" : `보관함 (${archivedCount})`}
            </button>
          )}
        </div>
      )}

      {error && <ErrorMessage message={error} onClose={() => setError(null)} onRetry={runs ? undefined : load} />}
      {runs === null && !error && (
        <div className="flex justify-center py-10">
          <Spinner className="h-5 w-5 text-gray-400" />
        </div>
      )}
      {runs?.length === 0 && <p className="py-10 text-center text-sm text-gray-500">아직 만든 시안이 없습니다.</p>}
      {runs && runs.length > 0 && shown.length === 0 && (
        <p className="py-10 text-center text-sm text-gray-500">
          {filtering ? "조건에 맞는 작업이 없습니다." : showArchived ? "보관한 작업이 없습니다." : "모든 작업을 보관했습니다."}
        </p>
      )}

      {shown.length > 0 && (
        <ul className="mt-4 divide-y">
          {shown.map((run) => {
            const { done, label } = progress(run);
            return (
              <li key={run.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                {renaming?.id === run.id ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      rename();
                    }}
                    className="flex min-w-0 flex-1 items-center gap-2"
                  >
                    <input
                      autoFocus
                      value={renaming.value}
                      maxLength={100}
                      onChange={(e) => setRenaming({ id: run.id, value: e.target.value })}
                      onKeyDown={(e) => e.key === "Escape" && setRenaming(null)}
                      placeholder={run.persona}
                      aria-label="작업 이름"
                      className={`${fieldClass} min-w-0 flex-1`}
                    />
                    <button className="text-sm text-primary hover:underline">저장</button>
                    <button type="button" onClick={() => setRenaming(null)} className="text-sm text-gray-500">
                      취소
                    </button>
                  </form>
                ) : (
                  <button onClick={() => onOpen(run.id)} className="min-w-0 flex-1 text-left">
                    <p className="truncate text-sm font-medium hover:text-primary">
                      <span className="mr-1.5 text-gray-500">{run.target_id}</span>
                      {run.name ?? run.persona}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-gray-500">
                      {run.name && `${run.persona} · `}
                      {run.product_name} · {run.mood} · 수정 {formatDate(run.updated_at)}
                    </p>
                  </button>
                )}
                <div className="flex items-center gap-2" title={label}>
                  <div className="flex gap-0.5">
                    {STAGES.map((stage, i) => (
                      <span key={stage} className={`h-1.5 w-5 rounded-full ${i < done ? "bg-primary" : "bg-gray-250"}`} />
                    ))}
                  </div>
                  <span className={`min-w-20 whitespace-nowrap text-xs ${done === STAGES.length ? "font-medium text-primary" : "text-gray-500"}`}>
                    {label}
                  </span>
                </div>
                <div className="flex gap-3 text-sm">
                  <button onClick={() => onOpen(run.id)} className="text-primary hover:underline">
                    이어서 만들기
                  </button>
                  <button
                    onClick={() => onNew({ ...run.input, persona: "" })}
                    title="제품 정보·Pod 스펙·사진은 그대로 두고 페르소나만 새로 적습니다"
                    className="text-gray-500 hover:text-gray-900"
                  >
                    이 입력으로 새로 만들기
                  </button>
                  <button
                    onClick={() => setRenaming({ id: run.id, value: run.name ?? "" })}
                    className="text-gray-500 hover:text-gray-900"
                  >
                    이름
                  </button>
                  <button onClick={() => archive(run, !run.archived)} className="text-gray-500 hover:text-gray-900">
                    {run.archived ? "꺼내기" : "보관"}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
