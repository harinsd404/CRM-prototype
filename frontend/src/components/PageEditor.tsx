import { useEffect, useRef, useState } from "react";
import { api, withBase } from "../api";
import {
  BODY_MAX,
  DEFAULT_ADJUST,
  sameAdjust,
  type ImageAdjust,
  HEADLINE_MAX,
  LAYOUTS,
  LAYOUT_LABELS,
  LAYOUT_SHORT,
  LAYOUT_RATIOS,
  selectedOption,
  type Layout,
  type PageEdit,
  type PodContent,
  type PodName,
  type RunState,
} from "../types";
import { Count } from "./CopyEditBox";
import ErrorMessage from "./ErrorMessage";
import FrameCrop from "./FrameCrop";
import LayoutIcon from "./LayoutIcon";
import { confirmAction } from "./ConfirmDialog";

interface Props {
  run: RunState;
  focus: PodName | null; // 미리보기에서 보고 있는 Pod
  onFocus: (pod: PodName, scroll?: boolean) => void; // scroll=false: 미리보기를 그 Pod로 옮기지 않는다
  onChange: (run: RunState) => void;
  // 확정 전 시안 (null = 고친 것 없음 → 저장된 시안, undefined = 지금 보이는 시안을 그대로 둔다)과 확정하지 않은 수정이 있는지
  onDraft: (html: string | null | undefined, dirty: boolean) => void;
  frame: HTMLIFrameElement | null; // 미리보기 iframe. 그 안에서 이미지를 직접 조정한다 (FrameCrop)
  frameVersion: number; // iframe이 새로 열릴 때마다 바뀐다
  toolbarHost: HTMLElement | null; // 편집 화면 맨 위 막대의 사진 조정 툴바 자리
  onReloadFrame: () => void; // 미리보기를 저장된 시안으로 새로 연다 (사진 조정이 iframe에 직접 입힌 스타일을 지운다)
  applyRef?: { current: (() => Promise<boolean>) | null };
}

type Text = { headline: string; body: string };
type Item = PodContent["items"][number];
type Snapshot = {
  items: Item[] | null;
  texts: Record<PodName, Text>;
  images: Record<PodName, number>;
  adjusts: Record<string, ImageAdjust>;
};
const GROUP_MS = 1500;

const PREVIEW_DELAY_MS = 400; // 카피를 치는 동안에는 미리보기 조립을 미룬다

function move(items: Item[], from: number, to: number): Item[] {
  const next = [...items];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

/** ④ 시안을 앞 단계로 돌아가지 않고 고친다. 고친 값은 확정하기 전까지 저장하지 않고 미리보기에만 보여 준다.
 *  - 확정: ①②③에서 고른 안을 바꾼다 (순서·레이아웃 → ① 수정본, 헤드·바디 → ② 수정본, 이미지 → ③ 다른 안 선택).
 *    단계 화면과 최종 시안이 항상 같은 값을 보여 준다.
 *  - 기존 디자인 유지: 고친 값을 버리고 저장된 시안으로 돌아간다. */
export default function PageEditor({
  run,
  focus,
  onFocus,
  onChange,
  onDraft,
  frame,
  frameVersion,
  toolbarHost,
  onReloadFrame,
  applyRef,
}: Props) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [texts, setTexts] = useState<Record<PodName, Text>>({});
  const [images, setImages] = useState<Record<PodName, number>>({});
  const [adjusts, setAdjusts] = useState<Record<string, ImageAdjust>>({}); // 이미지 주소 → 확대·초점
  const [cropPod, setCropPod] = useState<PodName | null>(null); // 미리보기에서 이미지를 조정 중인 Pod
  const [draftRun, setDraftRun] = useState<RunState | null>(null); // 고친 값을 적용해 본 실행 (경고·시안)
  const [previewing, setPreviewing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);
  const history = useRef<Snapshot[]>([]);
  const lastGroup = useRef<{ key: string; at: number } | null>(null);
  const [historySize, setHistorySize] = useState(0);

  const remember = (group?: string) => {
    const now = Date.now();
    const last = lastGroup.current;
    lastGroup.current = group ? { key: group, at: now } : null;
    if (group && last?.key === group && now - last.at < GROUP_MS) return;
    history.current.push({ items, texts, images, adjusts });
    setHistorySize(history.current.length);
  };
  const resetHistory = () => {
    history.current = [];
    lastGroup.current = null;
    setHistorySize(0);
  };
  const undo = () => {
    const prev = history.current.pop();
    if (!prev) return;
    setItems(prev.items);
    setTexts(prev.texts);
    setImages(prev.images);
    setAdjusts(prev.adjusts);
    setCropPod(null);
    lastGroup.current = null;
    setHistorySize(history.current.length);
  };
  const undoRef = useRef(undo);
  undoRef.current = undo;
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

  const plan = selectedOption(run, "pod");
  const copy = selectedOption(run, "copy");
  const baseItems = plan?.content.items ?? [];
  const currentItems = items ?? baseItems;

  // 저장된 값과 다른 것만 보낸다
  const edit: PageEdit = {};
  if (items && JSON.stringify(items) !== JSON.stringify(baseItems)) edit.items = items;
  const changedTexts = Object.fromEntries(
    Object.entries(texts).filter(([pod, text]) => {
      const saved = copy?.content.pods.find((p) => p.pod === pod);
      return saved && (saved.headline !== text.headline || saved.body !== text.body);
    }),
  );
  if (Object.keys(changedTexts).length) edit.copy = changedTexts;
  const changedImages = Object.fromEntries(
    Object.entries(images).filter(([pod, index]) => run.steps.image.slots[pod]?.selected !== index),
  );
  if (Object.keys(changedImages).length) edit.images = changedImages;
  const savedAdjust = (url: string) => run.image_adjust?.[url] ?? DEFAULT_ADJUST;
  const changedAdjusts = Object.fromEntries(
    Object.entries(adjusts).filter(([url, adjust]) => !sameAdjust(adjust, savedAdjust(url))),
  );
  if (Object.keys(changedAdjusts).length) edit.adjust = changedAdjusts;
  const editKey = JSON.stringify(edit);
  const dirty = editKey !== "{}";
  const changeCount =
    (edit.items ? 1 : 0) +
    Object.keys(changedTexts).length +
    Object.keys(changedImages).length +
    Object.keys(changedAdjusts).length;

  // 고칠 때마다 서버가 저장 없이 조립한 시안으로 미리보기를 바꾼다. 늦게 온 응답이 최신 결과를 덮지 않게 번호로 거른다
  useEffect(() => {
    const id = ++requestId.current;
    if (!dirty) {
      setDraftRun(null);
      setPreviewing(false);
      return;
    }
    setPreviewing(true);
    const timer = window.setTimeout(async () => {
      try {
        const result = await api.previewPage(run.id, JSON.parse(editKey));
        if (id !== requestId.current) return;
        setDraftRun(result);
        setError(null);
      } catch (err) {
        if (id === requestId.current) setError((err as Error).message);
      } finally {
        if (id === requestId.current) setPreviewing(false);
      }
    }, PREVIEW_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [editKey, run.id, run.updated_at, dirty]);

  const notify = useRef(onDraft);
  notify.current = onDraft;
  // 이미지를 조정하는 동안에는 미리보기를 다시 열지 않는다 (끄는 중에 새로 열리면 조정이 끊긴다).
  // 그동안 바뀐 값은 보이는 시안에 바로 입히고, 조정을 마치면 서버가 조립한 시안으로 바꾼다.
  // 수정이 있는지는 조정 중에도 알린다 (안 그러면 닫을 때 확정 안 한 조정을 묻지 않고 버린다)
  useEffect(() => {
    notify.current(cropPod ? undefined : dirty ? (draftRun?.html ?? null) : null, dirty);
  }, [dirty, draftRun, cropPod]);

  if (!plan || !copy) return null;

  const jobRunning = run.job != null && run.job.error == null;
  const disabled = saving || jobRunning;
  // 경고·알림은 고친 값을 적용해 본 결과로 보여 준다 (아직 안 왔으면 저장된 값)
  const view = (dirty && draftRun) || run;
  const viewPlan = selectedOption(view, "pod") ?? plan;
  const viewCopy = selectedOption(view, "copy") ?? copy;

  const clearEdits = () => {
    resetHistory();
    setItems(null);
    setTexts({});
    setImages({});
    setAdjusts({});
    setCropPod(null);
    setError(null);
  };

  const canApply = dirty && !disabled && !previewing && error == null;
  const confirm = async () => {
    setSaving(true);
    setError(null);
    try {
      onChange(await api.savePage(run.id, edit));
      clearEdits();
      return true;
    } catch (err) {
      setError((err as Error).message);
      return false;
    } finally {
      setSaving(false);
    }
  };
  if (applyRef) applyRef.current = canApply ? confirm : null;

  const keepImage = async (pod: PodName) => {
    setSaving(true);
    try {
      onChange(await api.keepImage(run.id, pod));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const chosenOption = (pod: PodName) => {
    const slot = run.steps.image.slots[pod];
    const index = images[pod] ?? slot?.selected;
    return index != null ? slot?.options[index] : undefined;
  };
  const adjustOf = (url: string) => adjusts[url] ?? savedAdjust(url);
  const cropUrl = cropPod ? chosenOption(cropPod)?.content.image_url : undefined;

  // 시안 속 이미지를 눌렀다: 그 Pod의 조정을 켜고, 오른쪽 카드도 보이게 한다 (미리보기는 그대로 둔다)
  const pickImage = (pod: PodName) => {
    setCropPod(pod);
    onFocus(pod, false);
    document.getElementById(`edit-card-${pod}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  };

  const setLayout = (index: number, layout: Layout) => {
    remember();
    setItems(currentItems.map((item, i) => (i === index ? { ...item, layout } : item)));
  };
  const moveItem = (from: number, to: number) => {
    remember();
    setItems(move(currentItems, from, to));
  };
  const setText = (pod: PodName, text: Text, field: keyof Text) => {
    remember(`${pod}-${field}`);
    setTexts((prev) => ({ ...prev, [pod]: text }));
  };
  const chooseImage = (pod: PodName, index: number) => {
    remember();
    setImages((prev) => ({ ...prev, [pod]: index }));
  };

  const podUrls = (pod: PodName) => (run.steps.image.slots[pod]?.options ?? []).map((o) => o.content.image_url);
  const baseLayout = (pod: PodName) => baseItems.find((b) => b.pod === pod)?.layout;
  const podEdited = (pod: PodName) =>
    pod in changedTexts ||
    pod in changedImages ||
    podUrls(pod).some((url) => url in changedAdjusts) ||
    currentItems.find((it) => it.pod === pod)?.layout !== baseLayout(pod);
  const revertPod = (pod: PodName) => {
    remember();
    const urls = podUrls(pod);
    setTexts(({ [pod]: _text, ...rest }) => rest);
    setImages(({ [pod]: _image, ...rest }) => rest);
    setAdjusts((prev) => Object.fromEntries(Object.entries(prev).filter(([url]) => !urls.includes(url))));
    if (items) setItems(items.map((it) => (it.pod === pod ? { ...it, layout: baseLayout(pod) ?? it.layout } : it)));
    if (cropPod === pod) setCropPod(null);
  };
  const discardAll = async () => {
    const ok = await confirmAction(`적용하지 않은 수정 ${changeCount}건을 모두 버릴까요?`, {
      confirmLabel: "모두 버리기",
      danger: true,
    });
    if (!ok) return;
    clearEdits();
    onReloadFrame();
  };

  // [Pod]로 시작하는 경고는 그 Pod 카드에, 나머지(순서·유형 분포 등)는 맨 위에 보여 준다
  const podWarnings = (pod: PodName) =>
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
          remember(`adjust-${cropUrl}`);
          setAdjusts((prev) => ({ ...prev, [cropUrl]: adjust }));
        }}
        onDone={() => setCropPod(null)}
      />
      <div className="sticky top-0 z-[5] space-y-2 rounded-lg border bg-white p-3 shadow-sm">
        <p className="text-xs text-gray-600">
          {dirty
            ? `적용하지 않은 수정 ${changeCount}건${previewing ? " · 미리보기 조립 중…" : " · 왼쪽은 적용 전 미리보기입니다"}`
            : "고친 내용은 적용하기 전까지 저장되지 않습니다."}
        </p>
        <div className="flex gap-2">
          <button
            onClick={undo}
            disabled={historySize === 0 || saving}
            title="실행 취소 (⌘Z)"
            aria-label="실행 취소"
            className="rounded-lg border bg-white px-3 py-2 text-sm hover:bg-gray-100 disabled:opacity-40"
          >
            ↶
          </button>
          <button
            onClick={discardAll}
            disabled={!dirty || saving}
            className="flex-1 rounded-lg border bg-white px-3 py-2 text-sm hover:bg-gray-100 disabled:opacity-40"
          >
            수정 버리기
          </button>
          <button
            onClick={confirm}
            disabled={!canApply}
            title="적용 (⌘S)"
            className="flex-1 rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-white hover:bg-primary-hover active:bg-primary-pressed disabled:opacity-40"
          >
            {saving ? "적용 중…" : "적용"}
          </button>
        </div>
      </div>

      {jobRunning && <p className="rounded-lg bg-gray-100 p-3 text-sm text-gray-600">생성이 끝나면 고칠 수 있습니다.</p>}
      {error && <ErrorMessage message={error} onClose={() => setError(null)} />}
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
        const text = texts[pod] ?? (saved ? { headline: saved.headline, body: saved.body } : null);
        const image = run.steps.image.slots[pod];
        const chosenImage = images[pod] ?? image?.selected;
        const chosen = chosenOption(pod);
        const adjust = chosen ? adjustOf(chosen.content.image_url) : DEFAULT_ADJUST;
        const stale = view.steps.image.slots[pod]?.stale ?? [];
        const sameAsPrevious = i > 0 && currentItems[i - 1].layout === item.layout;
        const warnings = podWarnings(pod);

        return (
          <article
            key={pod}
            id={`edit-card-${pod}`}
            onClick={() => onFocus(pod)}
            onFocusCapture={() => onFocus(pod)}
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
                  onClick={() => moveItem(i, i - 1)}
                  className="rounded border bg-white px-1.5 text-xs hover:bg-gray-100 disabled:opacity-30"
                >
                  ↑
                </button>
                <button
                  type="button"
                  aria-label={`${pod} 아래로`}
                  disabled={disabled || i === currentItems.length - 1}
                  onClick={() => moveItem(i, i + 1)}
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
                    const chosen = chosenImage === index;
                    return (
                      <button
                        key={index}
                        type="button"
                        disabled={disabled || chosen}
                        onClick={() => chooseImage(pod, index)}
                        title={`${index + 1}안 · ${option.content.brief.ratio}${fits ? "" : ` (${item.layout}에 맞지 않는 화면비)`}`}
                        className={`relative overflow-hidden rounded border-2 disabled:cursor-default ${
                          chosen ? "border-primary" : "border-transparent hover:border-gray-350"
                        }`}
                      >
                        <img
                          src={withBase(option.content.image_url)}
                          alt={`${pod} ${index + 1}안`}
                          className="aspect-square w-full object-cover"
                        />
                        <span
                          className={`absolute bottom-0 left-0 right-0 px-1 text-[10px] text-white ${
                            fits ? "bg-black/50" : "bg-danger"
                          }`}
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
                          onFocus(pod); // 미리보기를 그 Pod로 옮겨 이미지가 보이게 한다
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
                    {/* 알림 지우기는 바로 저장된다. 확정 전 수정이 있으면 알림이 다시 계산되므로 확정한 뒤에 쓴다 */}
                    {!dirty && (
                      <button
                        onClick={() => keepImage(pod)}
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
