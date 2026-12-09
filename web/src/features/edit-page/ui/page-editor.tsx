"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState, type RefObject } from "react";
import { BODY_MAX, Count, HEADLINE_MAX } from "@/entities/copy";
import { DEFAULT_ADJUST, FrameCrop, sameAdjust } from "@/entities/image";
import { LAYOUTS, LAYOUT_LABELS, LAYOUT_RATIOS, LAYOUT_SHORT, LayoutIcon, type Layout } from "@/entities/pod";
import { runningJob, selectedOption, useWriteRun } from "@/entities/run";
import { withBase } from "@/shared/api";
import { keepImage, previewPageEdit, savePageEdit } from "@/shared/api/generated/endpoints/runs/runs";
import type { RunState } from "@/shared/api/generated/model";
import { Button, ErrorMessage, confirmAction } from "@/shared/ui";
import { EMPTY_DRAFT, diffPage, moveItem, savedAdjust, type PageDraft, type Text } from "../model/page-edit";

interface Props {
  run: RunState;
  focus: string | null;
  onFocus: (pod: string, scroll?: boolean) => void;
  onDraft: (html: string | null | undefined, dirty: boolean) => void;
  frame: HTMLIFrameElement | null;
  frameVersion: number;
  toolbarHost: HTMLElement | null;
  onReloadFrame: () => void;
  applyRef: RefObject<(() => Promise<boolean>) | null>;
}

const GROUP_MS = 1500;
const PREVIEW_DELAY_MS = 400;

function startsNewGroup(last: { current: { key: string; at: number } | null }, group?: string) {
  const now = Date.now();
  const previous = last.current;
  last.current = group ? { key: group, at: now } : null;
  return !(group && previous?.key === group && now - previous.at < GROUP_MS);
}

function useDebounced<T>(value: T, delay: number) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

export function PageEditor({ run, focus, onFocus, onDraft, frame, frameVersion, toolbarHost, onReloadFrame, applyRef }: Props) {
  const writeRun = useWriteRun();
  const [draft, setDraft] = useState<PageDraft>(EMPTY_DRAFT);
  const [cropPod, setCropPod] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const history = useRef<PageDraft[]>([]);
  const lastGroup = useRef<{ key: string; at: number } | null>(null);
  const [historySize, setHistorySize] = useState(0);

  const remember = (group?: string) => {
    if (!startsNewGroup(lastGroup, group)) return;
    history.current.push(draft);
    setHistorySize(history.current.length);
  };
  const update = (patch: (d: PageDraft) => PageDraft, group?: string) => {
    remember(group);
    setDraft(patch);
  };
  const undo = () => {
    const prev = history.current.pop();
    if (!prev) return;
    setDraft(prev);
    setCropPod(null);
    lastGroup.current = null;
    setHistorySize(history.current.length);
  };
  const clearEdits = () => {
    history.current = [];
    lastGroup.current = null;
    setHistorySize(0);
    setDraft(EMPTY_DRAFT);
    setCropPod(null);
    setError(null);
  };

  const undoRef = useRef(undo);
  useEffect(() => {
    undoRef.current = undo;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.key.toLowerCase() !== "z") return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, [contenteditable=true]")) return;
      e.preventDefault();
      undoRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const { edit, texts: changedTexts, images: changedImages, adjusts: changedAdjusts, count, baseItems } = diffPage(run, draft);
  const editKey = JSON.stringify(edit);
  const dirty = editKey !== "{}";
  const requestedKey = useDebounced(editKey, PREVIEW_DELAY_MS);
  const preview = useQuery({
    queryKey: ["page-preview", run.id, run.updated_at, requestedKey],
    queryFn: ({ signal }) => previewPageEdit(run.id, JSON.parse(requestedKey), undefined, signal),
    enabled: dirty && requestedKey !== "{}",
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
  });
  const fresh = dirty && requestedKey === editKey && preview.isSuccess && !preview.isFetching;
  const draftRun = fresh ? preview.data : null;
  const previewing = dirty && !fresh && !preview.isError;
  const shownError = error ?? (dirty && preview.error ? preview.error.message : null);

  const notify = useRef(onDraft);
  useEffect(() => {
    notify.current = onDraft;
  });
  const draftHtml = draftRun?.html ?? null;
  useEffect(() => {
    notify.current(cropPod ? undefined : dirty ? (previewing ? undefined : draftHtml) : null, dirty);
  }, [dirty, draftHtml, previewing, cropPod]);

  const jobRunning = runningJob(run) !== null;
  const disabled = saving || jobRunning;
  const canApply = dirty && !disabled && !previewing && shownError == null;

  const confirm = async () => {
    setSaving(true);
    setError(null);
    try {
      writeRun(await savePageEdit(run.id, edit));
      clearEdits();
      return true;
    } catch (err) {
      setError((err as Error).message);
      return false;
    } finally {
      setSaving(false);
    }
  };
  const confirmRef = useRef(confirm);
  useEffect(() => {
    confirmRef.current = confirm;
  });
  useEffect(() => {
    applyRef.current = canApply ? () => confirmRef.current() : null;
    return () => {
      applyRef.current = null;
    };
  }, [canApply, applyRef]);

  const plan = selectedOption(run, "pod");
  const copy = selectedOption(run, "copy");
  if (!plan || !copy) return null;

  const currentItems = draft.items ?? baseItems;
  const view = (dirty && draftRun) || run;
  const viewPlan = selectedOption(view, "pod") ?? plan;
  const viewCopy = selectedOption(view, "copy") ?? copy;

  const keep = async (pod: string) => {
    setSaving(true);
    try {
      writeRun(await keepImage(run.id, encodeURIComponent(pod)));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const chosenOption = (pod: string) => {
    const slot = run.steps.image.slots[pod];
    const index = draft.images[pod] ?? slot?.selected;
    return index != null ? slot?.options[index] : undefined;
  };
  const adjustOf = (url: string) => draft.adjusts[url] ?? savedAdjust(run, url);
  const cropUrl = cropPod ? chosenOption(cropPod)?.content.image_url : undefined;

  const pickImage = (pod: string) => {
    setCropPod(pod);
    onFocus(pod, false);
    document.getElementById(`edit-card-${pod}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  };

  const setLayout = (index: number, layout: Layout) =>
    update((d) => ({ ...d, items: currentItems.map((item, i) => (i === index ? { ...item, layout } : item)) }));
  const move = (from: number, to: number) => update((d) => ({ ...d, items: moveItem(currentItems, from, to) }));
  const setText = (pod: string, text: Text, field: keyof Text) =>
    update((d) => ({ ...d, texts: { ...d.texts, [pod]: text } }), `${pod}-${field}`);
  const chooseImage = (pod: string, index: number) => update((d) => ({ ...d, images: { ...d.images, [pod]: index } }));

  const podUrls = (pod: string) => (run.steps.image.slots[pod]?.options ?? []).map((o) => o.content.image_url);
  const baseLayout = (pod: string) => baseItems.find((b) => b.pod === pod)?.layout;
  const podEdited = (pod: string) =>
    pod in changedTexts ||
    pod in changedImages ||
    podUrls(pod).some((url) => url in changedAdjusts) ||
    currentItems.find((it) => it.pod === pod)?.layout !== baseLayout(pod);
  const revertPod = (pod: string) => {
    const urls = podUrls(pod);
    update((d) => {
      const { [pod]: _text, ...texts } = d.texts;
      const { [pod]: _image, ...images } = d.images;
      return {
        items: d.items ? d.items.map((it) => (it.pod === pod ? { ...it, layout: baseLayout(pod) ?? it.layout } : it)) : null,
        texts,
        images,
        adjusts: Object.fromEntries(Object.entries(d.adjusts).filter(([url]) => !urls.includes(url))),
      };
    });
    if (cropPod === pod) setCropPod(null);
  };
  const discardAll = async () => {
    const ok = await confirmAction(`적용하지 않은 수정 ${count}건을 모두 버릴까요?`, { confirmLabel: "모두 버리기", danger: true });
    if (!ok) return;
    clearEdits();
    onReloadFrame();
  };

  const podWarnings = (pod: string) =>
    viewCopy.warnings.filter((w) => w.startsWith(`[${pod}] `)).map((w) => w.slice(pod.length + 3));
  const pageWarnings = [...viewPlan.warnings, ...viewCopy.warnings.filter((w) => !w.startsWith("["))];

  return (
    <div className="space-y-3">
      <FrameCrop
        frame={frame}
        frameVersion={frameVersion}
        toolbarHost={toolbarHost}
        target={cropUrl ? cropPod : null}
        value={cropUrl ? adjustOf(cropUrl) : DEFAULT_ADJUST}
        disabled={disabled}
        onPick={pickImage}
        onChange={(adjust) => {
          if (!cropUrl) return;
          update((d) => ({ ...d, adjusts: { ...d.adjusts, [cropUrl]: adjust } }), `adjust-${cropUrl}`);
        }}
        onDone={() => setCropPod(null)}
      />
      <div className="sticky top-0 z-[5] space-y-2 rounded-lg border bg-white p-3 shadow-sm">
        <p className="text-xs text-gray-600">
          {dirty
            ? `적용하지 않은 수정 ${count}건${previewing ? " · 미리보기 조립 중…" : " · 왼쪽은 적용 전 미리보기입니다"}`
            : "고친 내용은 적용하기 전까지 저장되지 않습니다."}
        </p>
        <div className="flex gap-2">
          <Button onClick={undo} disabled={historySize === 0 || saving} title="실행 취소 (⌘Z)" aria-label="실행 취소" className="px-3">
            ↶
          </Button>
          <Button onClick={discardAll} disabled={!dirty || saving} className="flex-1 px-3">
            수정 버리기
          </Button>
          <Button variant="primary" onClick={confirm} disabled={!canApply} title="적용 (⌘S)" className="flex-1 px-3">
            {saving ? "적용 중…" : "적용"}
          </Button>
        </div>
      </div>

      {jobRunning && <p className="rounded-lg bg-gray-100 p-3 text-sm text-gray-600">생성이 끝나면 고칠 수 있습니다.</p>}
      {shownError && (
        <ErrorMessage
          message={shownError}
          onClose={() => setError(null)}
          onRetry={!error && preview.isError ? () => preview.refetch() : undefined}
        />
      )}
      {pageWarnings.length > 0 && (
        <ul className="space-y-1 rounded-lg bg-warning-soft p-3 text-xs text-warning">
          {pageWarnings.map((w) => (
            <li key={w}>· {w}</li>
          ))}
        </ul>
      )}

      {currentItems.map((item, i) => {
        const pod = item.pod;
        const saved = copy.content.pods.find((p) => p.pod === pod);
        const text = draft.texts[pod] ?? (saved ? { headline: saved.headline, body: saved.body } : null);
        const image = run.steps.image.slots[pod];
        const chosenImage = draft.images[pod] ?? image?.selected;
        const chosen = chosenOption(pod);
        const adjust = chosen ? adjustOf(chosen.content.image_url) : DEFAULT_ADJUST;
        const stale = view.steps.image.slots[pod]?.stale ?? [];
        const sameAsPrevious = i > 0 && currentItems[i - 1].layout === item.layout;
        const warnings = podWarnings(pod);

        return (
          <article
            key={pod}
            id={`edit-card-${pod}`}
            onFocusCapture={() => onFocus(pod)}
            onPointerDown={() => onFocus(pod)}
            className={`space-y-3 rounded-lg border bg-white p-4 ${focus === pod ? "border-primary ring-1 ring-primary" : ""}`}
          >
            <header className="flex items-center gap-2">
              <span className="w-5 text-sm font-semibold text-gray-500">{i + 1}</span>
              <span className="text-sm font-semibold text-ink">{pod}</span>
              <span className="ml-auto flex gap-1">
                {podEdited(pod) && (
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => revertPod(pod)}
                    className="mr-1 rounded px-1.5 text-xs text-gray-500 underline hover:text-gray-900 disabled:opacity-30"
                  >
                    되돌리기
                  </button>
                )}
                <button
                  type="button"
                  aria-label={`${pod} 위로`}
                  disabled={disabled || i === 0}
                  onClick={() => move(i, i - 1)}
                  className="rounded border bg-white px-1.5 text-xs hover:bg-gray-100 disabled:opacity-30"
                >
                  ↑
                </button>
                <button
                  type="button"
                  aria-label={`${pod} 아래로`}
                  disabled={disabled || i === currentItems.length - 1}
                  onClick={() => move(i, i + 1)}
                  className="rounded border bg-white px-1.5 text-xs hover:bg-gray-100 disabled:opacity-30"
                >
                  ↓
                </button>
              </span>
            </header>

            <div>
              <p className="mb-1 text-xs text-gray-500">레이아웃</p>
              <div className="flex flex-wrap gap-1">
                {LAYOUTS.map((layout) => (
                  <button
                    key={layout}
                    type="button"
                    title={LAYOUT_LABELS[layout]}
                    disabled={disabled || item.layout === layout}
                    onClick={() => setLayout(i, layout)}
                    className={`flex items-center gap-1 rounded-md border px-1.5 py-1 text-xs disabled:cursor-default ${
                      item.layout === layout
                        ? sameAsPrevious
                          ? "border-danger bg-danger-soft font-semibold text-danger-strong"
                          : "border-primary bg-primary-soft font-semibold text-primary-pressed"
                        : "bg-white text-gray-600 hover:bg-gray-100 disabled:opacity-40"
                    }`}
                  >
                    <LayoutIcon layout={layout} />
                    {layout} {LAYOUT_SHORT[layout]}
                  </button>
                ))}
              </div>
              {sameAsPrevious && <p className="mt-1 text-xs text-danger">바로 위 Pod와 레이아웃이 같습니다.</p>}
            </div>

            {text && (
              <div className="space-y-1">
                <p className="text-xs text-gray-500">카피</p>
                <div className="flex items-center gap-2">
                  <input
                    aria-label={`${pod} 헤드카피`}
                    value={text.headline}
                    disabled={disabled}
                    onChange={(e) => setText(pod, { ...text, headline: e.target.value }, "headline")}
                    className="min-w-0 flex-1 rounded border bg-white px-2 py-1 text-sm font-semibold"
                  />
                  <Count length={text.headline.length} max={HEADLINE_MAX} />
                </div>
                <div className="flex items-start gap-2">
                  <textarea
                    aria-label={`${pod} 바디카피`}
                    value={text.body}
                    disabled={disabled}
                    rows={3}
                    onChange={(e) => setText(pod, { ...text, body: e.target.value }, "body")}
                    className="min-w-0 flex-1 rounded border bg-white px-2 py-1 text-sm"
                  />
                  <Count length={text.body.length} max={BODY_MAX} />
                </div>
                {warnings.length > 0 && (
                  <ul className="space-y-0.5 pt-1 text-xs text-warning">
                    {warnings.map((w) => (
                      <li key={w}>· {w}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {image && image.options.length > 0 && (
              <div>
                <p className="mb-1 text-xs text-gray-500">이미지 (③에서 만든 안)</p>
                <div className="grid grid-cols-4 gap-1.5">
                  {image.options.map((option, index) => {
                    const fits = LAYOUT_RATIOS[item.layout].includes(option.content.brief.ratio);
                    const isChosen = chosenImage === index;
                    return (
                      <button
                        key={index}
                        type="button"
                        disabled={disabled || isChosen}
                        onClick={() => chooseImage(pod, index)}
                        title={`${index + 1}안 · ${option.content.brief.ratio}${fits ? "" : ` (${item.layout}에 맞지 않는 화면비)`}`}
                        className={`relative overflow-hidden rounded border-2 disabled:cursor-default ${
                          isChosen ? "border-primary" : "border-transparent hover:border-gray-350"
                        }`}
                      >
                        <img
                          src={withBase(option.content.image_url)}
                          alt={`${pod} ${index + 1}안`}
                          className="aspect-square w-full object-cover"
                        />
                        <span
                          className={`absolute bottom-0 left-0 right-0 px-1 text-[10px] text-white ${fits ? "bg-black/50" : "bg-danger"}`}
                        >
                          {option.content.brief.ratio}
                        </span>
                      </button>
                    );
                  })}
                </div>
                {chosen && (
                  <div className="mt-2 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (cropPod === pod) setCropPod(null);
                        else {
                          setCropPod(pod);
                          onFocus(pod);
                        }
                      }}
                      disabled={disabled}
                      className={`rounded-lg border px-3 py-1.5 text-xs disabled:opacity-40 ${
                        cropPod === pod
                          ? "border-primary bg-primary-soft font-semibold text-primary-pressed"
                          : "bg-white text-gray-700 hover:bg-gray-100"
                      }`}
                    >
                      {cropPod === pod ? "조정 끝내기" : "미리보기에서 사진 크기·위치 조정"}
                    </button>
                    {!sameAdjust(adjust, DEFAULT_ADJUST) && (
                      <span className="text-xs text-gray-500">확대 {Math.round(adjust.zoom * 100)}%</span>
                    )}
                  </div>
                )}
                {stale.length > 0 && (
                  <div className="mt-2 rounded bg-warning-soft p-2 text-xs text-warning">
                    {stale.map((note) => (
                      <p key={note}>· {note}</p>
                    ))}
                    {!dirty && (
                      <button
                        type="button"
                        onClick={() => keep(pod)}
                        disabled={disabled}
                        className="mt-1 underline hover:text-gray-900 disabled:opacity-40"
                      >
                        지금 이미지 그대로 쓰기
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}
