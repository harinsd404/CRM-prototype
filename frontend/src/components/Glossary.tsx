import { useEffect, useRef, useState } from "react";
import { LAYOUTS, LAYOUT_LABELS, MOOD_LABELS, type Mood } from "../types";
import LayoutIcon from "./LayoutIcon";

const TERMS: { term: string; text: string }[] = [
  { term: "Pod", text: "CRM 페이지를 이루는 내용 블록 하나 (예: 디자인, 카메라). 블록마다 헤드카피·바디카피·이미지가 들어갑니다." },
  { term: "안", text: "AI가 한 번에 만드는 후보. 단계마다 3안이 나오고, 그중 하나를 골라 다음 단계로 넘깁니다." },
  { term: "타겟 구분", text: "타겟 번호(P1, P2…). 저장하는 이미지 파일 이름과 html_input.json에 쓰입니다." },
  { term: "eyebrow", text: "헤드카피 위의 작은 파란 글씨. Pod 이름이 그대로 들어갑니다." },
  { term: "헤드카피 · 바디카피", text: "Pod의 큰 제목과 그 아래 설명 문장." },
];

export default function Glossary() {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onClick = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onClick);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onClick);
    };
  }, [open]);

  return (
    <div ref={box} className="relative">
      <button
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-label="용어 설명"
        className="flex h-6 w-6 items-center justify-center rounded-full border text-xs text-gray-600 hover:bg-gray-100"
      >
        ?
      </button>
      {open && (
        <div className="absolute right-0 top-8 z-30 max-h-[70vh] w-[min(380px,calc(100vw-2rem))] overflow-y-auto overscroll-contain rounded-xl border bg-white p-4 text-left text-sm shadow-xl">
          <p className="font-semibold text-ink">진행 순서</p>
          <p className="mt-1 text-gray-600">
            ① Pod 순서·레이아웃 → ② 카피 → ③ 이미지 단계마다 AI가 3안을 만들고, 하나를 고르면 다음 단계로 넘어갑니다. ④에서
            고른 결과를 시안으로 조립하고 직접 고친 뒤 ZIP으로 내려받습니다.
          </p>
          <dl className="mt-3 space-y-2">
            {TERMS.map(({ term, text }) => (
              <div key={term}>
                <dt className="font-semibold text-ink">{term}</dt>
                <dd className="text-gray-600">{text}</dd>
              </div>
            ))}
            <div>
              <dt className="font-semibold text-ink">소구 강도 (무드)</dt>
              {(Object.keys(MOOD_LABELS) as Mood[]).map((mood) => (
                <dd key={mood} className="text-gray-600">
                  <b className="font-mono">{mood}</b> {MOOD_LABELS[mood].name} — {MOOD_LABELS[mood].guide}
                </dd>
              ))}
            </div>
            <div>
              <dt className="font-semibold text-ink">레이아웃</dt>
              {LAYOUTS.map((layout) => (
                <dd key={layout} className="mt-1 flex items-center gap-2 text-gray-600">
                  <LayoutIcon layout={layout} />
                  <b className="font-mono">{layout}</b> {LAYOUT_LABELS[layout]}
                </dd>
              ))}
            </div>
          </dl>
        </div>
      )}
    </div>
  );
}
