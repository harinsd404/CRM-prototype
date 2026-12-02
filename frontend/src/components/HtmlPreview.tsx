import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { STEP_ORDER, isStepComplete, stageLabel, type PodName, type RunState } from "../types";
import ErrorMessage from "./ErrorMessage";
import { ask, isConfirmOpen } from "./ConfirmDialog";
import PageEditor from "./PageEditor";

const PAGE_WIDTH = 1440; // 시안 템플릿의 고정 폭
const FRAME_HEIGHT = 900;

interface Props {
  run: RunState;
  onChange: (run: RunState) => void;
}

/** ④ 최종 시안: 선택된 결과를 템플릿으로 조립하고 iframe으로 미리 본다.
 *  수정 모드는 창 전체를 덮는 편집 화면으로 열린다: 왼쪽 미리보기(남은 폭·창 높이) + 오른쪽 수정 패널 (PageEditor). */
export default function HtmlPreview({ run, onChange }: Props) {
  const ready = STEP_ORDER.every((step) => isStepComplete(run, step));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fit, setFit] = useState(true); // 패널 폭에 맞춰 축소 / 실제 크기(가로 스크롤)
  const sectionRef = useRef<HTMLElement>(null);
  const frameBoxRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ width: PAGE_WIDTH, height: FRAME_HEIGHT });
  const [editing, setEditing] = useState(false);
  const [focus, setFocus] = useState<PodName | null>(null); // 수정 중인 Pod. 미리보기를 그 섹션으로 옮긴다
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [frameKey, setFrameKey] = useState(0); // 바꾸면 미리보기를 새로 연다
  const [frameVersion, setFrameVersion] = useState(0); // iframe이 새로 열릴 때마다 +1 (PageEditor가 이벤트를 다시 붙인다)
  const [toolbarHost, setToolbarHost] = useState<HTMLDivElement | null>(null); // 편집 화면 맨 위 막대의 사진 조정 툴바 자리
  const frameScroll = useRef<number | null>(null); // 시안을 다시 열어도 보던 위치를 지킨다
  const [draft, setDraft] = useState<{ html: string | null; dirty: boolean }>({ html: null, dirty: false }); // 확정 전 시안

  useEffect(() => {
    const box = frameBoxRef.current;
    if (!box) return;
    const observer = new ResizeObserver(([entry]) =>
      setBox({ width: entry.contentRect.width, height: entry.contentRect.height }),
    );
    observer.observe(box);
    return () => observer.disconnect();
  }, [run.html, editing]);
  const scale = fit ? Math.min(1, box.width / PAGE_WIDTH) : 1;
  const [contentHeight, setContentHeight] = useState<number | null>(null);
  const contentObserver = useRef<ResizeObserver | null>(null);
  useEffect(() => () => contentObserver.current?.disconnect(), []);
  const frameHeight = editing
    ? Math.max(200, box.height)
    : contentHeight != null
      ? contentHeight * scale
      : FRAME_HEIGHT;

  // 편집 화면은 단계가 모두 골라져 있고 조립된 시안이 있을 때만 보인다
  const editorOpen = editing && ready && run.html != null;
  // 편집 중에 그 조건이 깨지면 (다른 탭·생성 작업이 단계를 바꿈) 편집 모드도 닫는다. 안 그러면 다시 열 버튼도 꺼진 채 남는다
  useEffect(() => {
    if (editing && !editorOpen) {
      setEditing(false);
      setDraft({ html: null, dirty: false });
    }
  }, [editing, editorOpen]);

  // 편집 화면이 창을 덮는 동안 뒤 페이지는 스크롤되지 않게 한다 (화면이 보이는 조건과 같게 둬야 잠금이 남지 않는다)
  useEffect(() => {
    if (!editorOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [editorOpen]);

  const applyRef = useRef<(() => Promise<boolean>) | null>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<() => void>(() => {});
  const toggleEditing = async () => {
    if (editing && draft.dirty) {
      const apply = applyRef.current;
      const choice = await ask(
        "적용하지 않은 수정이 있습니다.",
        [
          { label: "버리고 닫기", value: "discard", tone: "danger" },
          ...(apply ? [{ label: "적용하고 닫기", value: "apply" }] : []),
        ],
        { cancelLabel: "계속 편집" },
      );
      if (choice === null) return;
      if (choice === "apply" && !(await apply?.())) return;
    }
    setEditing(!editing);
    setDraft({ html: null, dirty: false });
  };

  toggleRef.current = toggleEditing;

  useEffect(() => {
    if (!editorOpen) return;
    const opener = document.activeElement as HTMLElement | null;
    editorRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      const editor = editorRef.current;
      const isApply = (e.metaKey || e.ctrlKey) && (e.key.toLowerCase() === "s" || e.key === "Enter");
      // 확인창이 위에 떠 있으면 키 입력은 확인창 것이다. 포커스를 빼앗거나 적용하지 않고, ⌘S의 브라우저 저장 창만 막는다
      if (isConfirmOpen()) {
        if (isApply) e.preventDefault();
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        toggleRef.current();
      } else if (isApply) {
        e.preventDefault();
        applyRef.current?.();
      } else if (e.key === "Tab" && editor) {
        const focusable = [
          ...editor.querySelectorAll<HTMLElement>(
            "button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href], iframe",
          ),
        ];
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const inside = editor.contains(document.activeElement);
        if (e.shiftKey && (!inside || document.activeElement === first || document.activeElement === editor)) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && (!inside || document.activeElement === last)) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      opener?.focus();
    };
  }, [editorOpen]);

  // 미리보기를 그 Pod 섹션으로 옮긴다. scrollIntoView는 바깥 페이지까지 스크롤하므로 iframe 안의 창만 움직인다
  const scrollToPod = (pod: PodName | null) => {
    const doc = frameRef.current?.contentDocument;
    const section = pod && doc?.querySelector<HTMLElement>(`section[data-pod="${CSS.escape(pod)}"]`);
    if (section) doc?.defaultView?.scrollTo({ top: section.offsetTop });
  };

  // 오른쪽 카드를 누르면 미리보기도 그 Pod로 옮긴다. 시안 속 이미지를 눌렀을 때(scroll=false)는 보던 자리를 그대로 둔다
  const focusPod = (pod: PodName, scroll = true) => {
    if (scroll && pod !== focus) scrollToPod(pod);
    setFocus(pod);
  };

  // 고칠 때마다 시안을 다시 조립해 iframe이 새로 열린다. 보던 위치를 되살리고(처음이면 고치던 Pod로), 스크롤을 기억한다
  const onFrameLoad = () => {
    const win = frameRef.current?.contentWindow;
    if (win) {
      if (frameScroll.current != null) win.scrollTo({ top: frameScroll.current });
      else scrollToPod(focus);
      win.addEventListener("scroll", () => (frameScroll.current = win.scrollY));
      const body = win.document.body;
      contentObserver.current?.disconnect();
      if (body) {
        const measure = () => setContentHeight(Math.ceil(body.scrollHeight));
        measure();
        contentObserver.current = new ResizeObserver(measure);
        contentObserver.current.observe(body);
      }
    }
    setFrameVersion((v) => v + 1);
  };

  const render = async () => {
    setBusy(true);
    setError(null);
    try {
      onChange(await api.render(run.id));
      sectionRef.current?.scrollIntoView({ behavior: "smooth" });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const viewLinks = run.html && (
    <>
      <button onClick={() => setFit(!fit)} className="text-sm text-gray-500 underline hover:text-gray-900">
        {fit ? "실제 크기로 보기" : "화면에 맞춰 보기"}
      </button>
      <a href={api.previewUrl(run)} target="_blank" rel="noreferrer" className="text-sm text-gray-500 underline">
        새 탭에서 열기
      </a>
    </>
  );

  // 시안은 폭 1440px 고정 페이지. 맞춤 보기는 상자 폭에 맞춰 축소하고, 실제 크기는 가로 스크롤로 본다
  const preview = run.html && (
    <div
      ref={frameBoxRef}
      className={`relative rounded-lg border bg-white ${fit ? "overflow-clip" : "overflow-x-auto"} ${
        editing ? "min-h-0 min-w-0 flex-1" : ""
      }`}
    >
      <div style={{ height: frameHeight, width: PAGE_WIDTH * scale }}>
        <iframe
          ref={frameRef}
          key={frameKey}
          title="CRM 시안 미리보기"
          // 확정 전 수정이 있으면 서버가 저장 없이 조립한 시안을 보여 준다
          {...(editing && draft.html ? { srcDoc: draft.html } : { src: api.previewUrl(run) })}
          onLoad={onFrameLoad}
          style={{ width: PAGE_WIDTH, height: frameHeight / scale, transform: `scale(${scale})` }}
          className="block origin-top-left"
        />
      </div>
    </div>
  );

  return (
    <section ref={sectionRef} id="step-render" className={`scroll-mt-28 rounded-xl border bg-white p-6 ${ready ? "" : "opacity-50"}`}>
      <div className="flex items-center justify-between">
        <h2 className="font-semibold text-ink">{stageLabel("render")}</h2>
        <div className="flex items-center gap-3">
          {viewLinks}
          {run.html && (
            <button
              onClick={toggleEditing}
              disabled={!ready}
              className="rounded-lg border bg-white px-4 py-2 text-sm text-gray-700 hover:bg-gray-100 disabled:opacity-40"
            >
              시안 수정하기
            </button>
          )}
          <button
            onClick={render}
            disabled={!ready || busy}
            className="rounded-lg bg-primary hover:bg-primary-hover active:bg-primary-pressed px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
          >
            {busy ? "조립 중…" : run.html ? "다시 조립" : "시안 조립"}
          </button>
        </div>
      </div>

      {!ready && <p className="mt-3 text-sm text-gray-500">①~③ 단계(이미지는 모든 Pod)에서 선택하면 조립할 수 있습니다.</p>}
      {error && <ErrorMessage message={error} onClose={() => setError(null)} />}

      {run.html && !editorOpen && <div className="mt-5">{preview}</div>}

      {/* 편집 화면: 창 전체를 덮는다 (앱 헤더·피드백 버튼 위) */}
      {editorOpen && (
        <div
          ref={editorRef}
          role="dialog"
          aria-modal="true"
          aria-label="시안 수정"
          tabIndex={-1}
          className="fixed inset-0 z-50 flex flex-col bg-gray-100 outline-none"
        >
          <div className="flex items-center justify-between gap-4 border-b bg-white px-5 py-2.5">
            <h2 className="shrink-0 font-semibold text-ink">④ 시안 수정</h2>
            {/* 사진 조정 툴바 자리 (PageEditor → FrameCrop). 미리보기 위에 겹치면 사진 위쪽 손잡이를 가려 잡을 수 없다 */}
            <div ref={setToolbarHost} className="min-w-0 flex-1" />
            <div className="flex shrink-0 items-center gap-3">
              {viewLinks}
              <button
                onClick={toggleEditing}
                className="rounded-lg border bg-white px-4 py-2 text-sm text-gray-700 hover:bg-gray-100"
              >
                수정 닫기 <span className="text-xs text-gray-400">Esc</span>
              </button>
            </div>
          </div>
          <div className="flex min-h-0 flex-1 gap-4 p-4">
            {preview}
            <div className="w-[400px] shrink-0 overflow-y-auto overscroll-contain rounded-lg bg-gray-50">
              <div className="p-3">
                <PageEditor
                  run={run}
                  focus={focus}
                  onFocus={focusPod}
                  onChange={onChange}
                  onDraft={(html, dirty) => setDraft((prev) => ({ html: html === undefined ? prev.html : html, dirty }))}
                  frame={frameRef.current}
                  frameVersion={frameVersion}
                  toolbarHost={toolbarHost}
                  onReloadFrame={() => setFrameKey((k) => k + 1)}
                  applyRef={applyRef}
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
