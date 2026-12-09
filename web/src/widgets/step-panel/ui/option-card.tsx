"use client";

import type { KeyboardEvent, MouseEvent } from "react";
import { CopyOptionBody, countCopyChanges } from "@/entities/copy";
import { ImageOptionBody } from "@/entities/image";
import { PodOptionBody, countPodChanges } from "@/entities/pod";
import type { StepName } from "@/entities/run";
import type { CopyOption, ImageOption, PodOption } from "@/shared/api/generated/model";
import { CheckIcon } from "@/shared/ui";

export interface CardOption {
  angle: string;
  content: PodOption | CopyOption | ImageOption;
  warnings: string[];
}

interface Props {
  index: number;
  step: StepName;
  option: CardOption;
  original: CardOption | null;
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
}

const REVISED_IMAGE = /^(\d+)번 수정 · (.+)$/;

function countChanges(step: StepName, content: CardOption["content"], original: CardOption["content"]) {
  if (step === "pod") return countPodChanges(content as PodOption, original as PodOption);
  if (step === "copy") return countCopyChanges(content as CopyOption, original as CopyOption);
  return 0;
}

const fromNestedControl = (e: MouseEvent | KeyboardEvent) =>
  e.target !== e.currentTarget && (e.target as Element).closest("button, a, details, summary, input, textarea") !== null;

export function OptionCard({ index, step, option, original, selected, disabled, onSelect }: Props) {
  const changes = original ? countChanges(step, option.content, original.content) : 0;
  const revisedFrom = step === "image" ? REVISED_IMAGE.exec(option.angle) : null;
  const choose = (e: MouseEvent) => {
    if (!disabled && !fromNestedControl(e)) onSelect();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      if (!disabled) onSelect();
    }
  };

  return (
    <div
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-pressed={selected}
      aria-disabled={disabled}
      onClick={choose}
      onKeyDown={onKeyDown}
      className={`group flex cursor-pointer flex-col rounded-xl border-2 bg-white p-4 text-left text-sm transition ${
        disabled ? "cursor-wait" : ""
      } ${selected ? "border-primary ring-2 ring-primary-soft" : "border-gray-200 hover:border-gray-350"}`}
    >
      <span className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5">
          <span
            className={`rounded-md px-2 py-0.5 text-xs font-bold ${
              selected ? "bg-primary-soft text-primary-pressed" : "bg-gray-100 text-gray-600"
            }`}
          >
            {index + 1}안
          </span>
          {original && (
            <span className="rounded-md bg-ink px-2 py-0.5 text-xs font-semibold text-white">
              ✎ 수정됨{changes > 0 && ` · ${changes}곳`}
            </span>
          )}
          {revisedFrom && (
            <span className="rounded-md bg-ink px-2 py-0.5 text-xs font-semibold text-white">✎ {revisedFrom[1]}안 수정본</span>
          )}
        </span>
        {selected ? (
          <span className="flex shrink-0 items-center gap-0.5 rounded-full bg-primary px-2 py-0.5 text-xs font-semibold text-white">
            <CheckIcon className="h-3 w-3" />
            선택됨
          </span>
        ) : (
          <span className="shrink-0 rounded-full border px-2 py-0.5 text-xs text-gray-500 opacity-0 transition group-hover:opacity-100">
            클릭해서 선택
          </span>
        )}
      </span>
      <p className="mt-2 leading-snug font-semibold text-ink">{revisedFrom ? `요청: ${revisedFrom[2]}` : option.angle}</p>

      {option.warnings.length > 0 && (
        <ul className="mt-2 space-y-0.5 rounded-lg bg-warning-soft p-2 text-xs text-warning">
          {option.warnings.map((w, i) => (
            <li key={i}>⚠ {w}</li>
          ))}
        </ul>
      )}

      <div className="mt-2 space-y-2">
        {step === "pod" && (
          <PodOptionBody content={option.content as PodOption} original={(original?.content as PodOption | undefined) ?? null} />
        )}
        {step === "copy" && (
          <CopyOptionBody content={option.content as CopyOption} original={(original?.content as CopyOption | undefined) ?? null} />
        )}
        {step === "image" && <ImageOptionBody content={option.content as ImageOption} title={`${index + 1}번 · ${option.angle}`} />}
      </div>
    </div>
  );
}
