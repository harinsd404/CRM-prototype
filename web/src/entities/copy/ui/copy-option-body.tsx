import type { CopyOption } from "@/shared/api/generated/model";
import { CHANGED_BLOCK, ChangedTag, Rationale } from "@/shared/ui";
import { copyChanged } from "../model/changes";
import { BODY_MAX, HEADLINE_MAX } from "../model/limits";

export function CopyOptionBody({ content, original }: { content: CopyOption; original: CopyOption | null }) {
  return (
    <>
      <ol className="space-y-1.5">
        {content.pods.map((p, i) => {
          const before = original?.pods.find((b) => b.pod === p.pod);
          const changed = original !== null && copyChanged(p, before);
          return (
            <li key={i} className={`rounded-lg border p-3 ${changed ? CHANGED_BLOCK : "border-gray-200"}`}>
              <p className="flex items-center gap-1.5 text-xs font-semibold text-primary">
                {p.eyebrow}
                {changed && <ChangedTag />}
              </p>
              <p className="mt-1 text-[15px] leading-snug font-bold text-ink">{p.headline}</p>
              <p className="mt-1.5 leading-relaxed text-gray-700">{p.body}</p>
              <p className="mt-2 flex flex-wrap gap-1 text-[11px] text-gray-500">
                <span
                  className={`rounded px-1.5 py-0.5 ${p.headline.length > HEADLINE_MAX ? "bg-danger-soft text-danger" : "bg-gray-100"}`}
                >
                  헤드 {p.headline.length}/{HEADLINE_MAX}자
                </span>
                <span className={`rounded px-1.5 py-0.5 ${p.body.length > BODY_MAX ? "bg-danger-soft text-danger" : "bg-gray-100"}`}>
                  바디 {p.body.length}/{BODY_MAX}자
                </span>
                <span className="rounded bg-gray-100 px-1.5 py-0.5">유형 {p.headline_type}</span>
                <span className="rounded bg-gray-100 px-1.5 py-0.5">어미 {p.ending_order}</span>
                {p.target_scene && <span className="rounded bg-primary-soft px-1.5 py-0.5">타겟 장면 {p.target_scene}</span>}
              </p>
              {changed && before && (
                <details className="mt-2 text-xs">
                  <summary className="cursor-pointer text-gray-500 hover:text-gray-800">AI 원안 보기</summary>
                  <div className="mt-1 rounded bg-white p-2 text-gray-500">
                    {before.headline !== p.headline && <p className="font-semibold line-through">{before.headline}</p>}
                    {before.body !== p.body && <p className="mt-0.5 line-through">{before.body}</p>}
                  </div>
                </details>
              )}
            </li>
          );
        })}
      </ol>
      <Rationale label="카피 기획 의도" text={content.rationale} />
    </>
  );
}
