"use client";

import { useEffect, useRef, useState } from "react";
import { STEP_ORDER, isStepComplete, stageLabel, useWriteRun } from "@/entities/run";
import { PageEditor } from "@/features/edit-page";
import { withBase } from "@/shared/api";
import { useRenderRun } from "@/shared/api/generated/endpoints/runs/runs";
import type { RunState } from "@/shared/api/generated/model";
import { Button, ErrorMessage, ask, isConfirmOpen } from "@/shared/ui";

const PAGE_WIDTH = 1440;
const FRAME_HEIGHT = 900;

const previewUrl = (run: RunState) =>
  withBase(`/api/runs/${run.id}/preview?v=${encodeURIComponent(run.updated_at)}`);

export function PreviewPane({ run }: { run: RunState }) {
  const writeRun = useWriteRun();
  const ready = STEP_ORDER.every((step) => isStepComplete(run, step));
  const sectionRef = useRef<HTMLElement>(null);
  const render = useRenderRun({
    mutation: {
      onSuccess: (next) => {
        writeRun(next);
        sectionRef.current?.scrollIntoView({ behavior: "smooth" });
      },
    },
  });
  const [fit, setFit] = useState(true);
  const [frameBox, setFrameBox] = useState<HTMLDivElement | null>(null);
  const [box, setBox] = useState({ width: PAGE_WIDTH, height: FRAME_HEIGHT });
  const [editing, setEditing] = useState(false);
  const [focus, setFocus] = useState<string | null>(null);
  const [frame, setFrame] = useState<HTMLIFrameElement | null>(null);
  const [frameKey, setFrameKey] = useState(0);
  const [frameVersion, setFrameVersion] = useState(0);
  const [toolbarHost, setToolbarHost] = useState<HTMLDivElement | null>(null);
  const frameScroll = useRef<number | null>(null);
  const [draft, setDraft] = useState<{ html: string | null; dirty: boolean }>({ html: null, dirty: false });
  const [contentHeight, setContentHeight] = useState<number | null>(null);
  const contentObserver = useRef<ResizeObserver | null>(null);

  useEffect(() => {
    if (!frameBox) return;
    const observer = new ResizeObserver(([entry]) => setBox({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(frameBox);
    return () => observer.disconnect();
  }, [frameBox]);
  useEffect(() => () => contentObserver.current?.disconnect(), []);

  const scale = fit ? Math.min(1, box.width / PAGE_WIDTH) : 1;
  const frameHeight = editing ? Math.max(200, box.height) : contentHeight != null ? contentHeight * scale : FRAME_HEIGHT;

  const editorOpen = editing && ready && run.html != null;
  if (editing && !editorOpen) {
    setEditing(false);
    setDraft({ html: null, dirty: false });
  }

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
  const toggleRef = useRef(toggleEditing);
  useEffect(() => {
    toggleRef.current = toggleEditing;
  });

  useEffect(() => {
    if (!editorOpen) return;
    const opener = document.activeElement as HTMLElement | null;
    editorRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      const editor = editorRef.current;
      const isApply = (e.metaKey || e.ctrlKey) && (e.key.toLowerCase() === "s" || e.key === "Enter");
      if (isConfirmOpen()) {
        if (isApply) e.preventDefault();
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        void toggleRef.current();
      } else if (isApply) {
        e.preventDefault();
        void applyRef.current?.();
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

  const scrollToPod = (pod: string | null) => {
    const doc = frame?.contentDocument;
    const section = pod && doc?.querySelector<HTMLElement>(`section[data-pod="${CSS.escape(pod)}"]`);
    if (section) doc?.defaultView?.scrollTo({ top: section.offsetTop });
  };

  const focusPod = (pod: string, scroll = true) => {
    if (scroll && pod !== focus) scrollToPod(pod);
    setFocus(pod);
  };

  const onFrameLoad = () => {
    const win = frame?.contentWindow;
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

  const viewLinks = run.html && (
    <>
      <button onClick={() => setFit(!fit)} className="text-sm text-gray-500 underline hover:text-gray-900">
        {fit ? "실제 크기로 보기" : "화면에 맞춰 보기"}
      </button>
      <a href={previewUrl(run)} target="_blank" rel="noreferrer" className="text-sm text-gray-500 underline">
        새 탭에서 열기
      </a>
    </>
  );

  const preview = run.html && (
    <div
      ref={setFrameBox}
      className={`relative rounded-lg border bg-white ${fit ? "overflow-clip" : "overflow-x-auto"} ${editing ? "min-h-0 min-w-0 flex-1" : ""}`}
    >
      <div style={{ height: frameHeight, width: PAGE_WIDTH * scale }}>
        <iframe
          ref={setFrame}
          key={frameKey}
          title="CRM 시안 미리보기"
          sandbox="allow-same-origin"
          referrerPolicy="no-referrer"
          {...(editing && draft.html ? { srcDoc: draft.html } : { src: previewUrl(run) })}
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
            <Button onClick={toggleEditing} disabled={!ready}>
              시안 수정하기
            </Button>
          )}
          <Button variant="primary" onClick={() => render.mutate({ runId: run.id })} disabled={!ready || render.isPending}>
            {render.isPending ? "조립 중…" : run.html ? "다시 조립" : "시안 조립"}
          </Button>
        </div>
      </div>

      {!ready && <p className="mt-3 text-sm text-gray-500">①~③ 단계(이미지는 모든 Pod)에서 선택하면 조립할 수 있습니다.</p>}
      {render.error && <ErrorMessage message={render.error.message} onClose={() => render.reset()} />}

      {run.html && !editorOpen && <div className="mt-5">{preview}</div>}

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
            <div ref={setToolbarHost} className="min-w-0 flex-1" />
            <div className="flex shrink-0 items-center gap-3">
              {viewLinks}
              <Button onClick={toggleEditing}>
                수정 닫기 <span className="text-xs text-gray-400">Esc</span>
              </Button>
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
                  onDraft={(html, dirty) => setDraft((prev) => ({ html: html === undefined ? prev.html : html, dirty }))}
                  frame={frame}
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
