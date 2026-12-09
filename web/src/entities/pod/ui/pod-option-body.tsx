"use client";

import { useState } from "react";
import type { PodOption } from "@/shared/api/generated/model";
import { CHANGED_BLOCK, ChangedTag, Rationale } from "@/shared/ui";
import { podChanged } from "../model/changes";
import { LAYOUT_LABELS, LAYOUT_SHORT } from "../model/layout";
import { LayoutIcon } from "./layout-icon";

export function PodOptionBody({ content, original }: { content: PodOption; original: PodOption | null }) {
  const [fullReasons, setFullReasons] = useState(false);
  return (
    <>
      <p className="rounded-lg bg-gray-50 p-2.5 text-xs leading-relaxed text-gray-600">
        <span className="mr-1 font-semibold text-gray-700">타겟</span>
        {content.target_summary}
      </p>
      <ol className="space-y-1.5">
        {content.items.map((item, i) => {
          const changed = original !== null && podChanged(item, i, original);
          const before = original?.items.find((b) => b.pod === item.pod);
          const fromIndex = original ? original.items.findIndex((b) => b.pod === item.pod) : i;
          return (
            <li key={i} className={`rounded-lg border p-2.5 ${changed ? CHANGED_BLOCK : "border-gray-200"}`}>
              <div className="flex items-center gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-ink text-[11px] font-bold text-white">
                  {i + 1}
                </span>
                <span className="font-semibold text-ink">{item.pod}</span>
                {changed && <ChangedTag />}
                <span className="flex-1" />
                <span className="flex items-center gap-1.5" title={LAYOUT_LABELS[item.layout]}>
                  <LayoutIcon layout={item.layout} />
                  <span className="text-xs text-gray-500">
                    <span className="font-mono">{item.layout}</span> {LAYOUT_SHORT[item.layout]}
                  </span>
                </span>
              </div>
              {changed && before && (
                <p className="mt-1.5 text-xs text-gray-500">
                  AI 원안:{" "}
                  <span className="line-through">
                    {fromIndex + 1}번째 · {before.layout}
                  </span>
                </p>
              )}
              <p className={`mt-1.5 text-xs leading-relaxed text-gray-500 ${fullReasons ? "" : "line-clamp-2"}`} title={item.reason}>
                {item.reason}
              </p>
            </li>
          );
        })}
      </ol>
      <button
        type="button"
        onClick={() => setFullReasons(!fullReasons)}
        className="text-left text-xs text-gray-500 underline hover:text-gray-900"
      >
        {fullReasons ? "Pod별 근거 줄이기" : "Pod별 근거 전체 보기"}
      </button>
      <Rationale label="이 순서로 구성한 이유" text={content.rationale} />
    </>
  );
}
