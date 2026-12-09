"use client";

import { useState } from "react";
import { CopyEditBox } from "@/entities/copy";
import type { StepContents, StepName } from "@/entities/run";
import { PodEditBox } from "@/features/edit-pod-order";
import { CopyReviseBox } from "@/features/revise-request";
import type { CopyOption, CopySlot, ImageSlot, PodOption, PodSlot } from "@/shared/api/generated/model";
import { ErrorText, PencilIcon, PendingCard, RefreshIcon, RequestBox, SparkleIcon, Spinner } from "@/shared/ui";
import { OptionCard, type CardOption } from "./option-card";

export type AnySlot = PodSlot | CopySlot | ImageSlot;

interface Props {
  step: StepName;
  slotName: string;
  title: string | null;
  slot: AnySlot | null;
  busyKey: string | null;
  blocked: boolean;
  selectDisabled: boolean;
  generating: boolean;
  onGenerate: ((feedback?: string) => Promise<boolean>) | null;
  onSelect: (index: number, edited?: StepContents[StepName]) => void;
  onRevise: (index: number, request: string, pods?: string[]) => Promise<boolean>;
  onKeep: () => void;
}

export function SlotView({
  step,
  slotName,
  title,
  slot,
  busyKey,
  blocked,
  selectDisabled,
  generating,
  onGenerate,
  onSelect,
  onRevise,
  onKeep,
}: Props) {
  const [requesting, setRequesting] = useState(false);
  const [revising, setRevising] = useState<number | null>(null);
  const chosen = slot?.selected != null ? ((slot.edited ?? slot.options[slot.selected]) as CardOption) : null;

  return (
    <div className={title ? "mt-6 border-t pt-5" : "mt-4"}>
      {title && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-ink">
            {title}
            {slot?.selected != null && <span className="ml-2 font-normal text-primary">{slot.selected + 1}번 선택</span>}
          </h3>
          {onGenerate && (
            <div className="flex items-center gap-1.5">
              {generating && (
                <span className="flex items-center gap-1 text-xs text-gray-500">
                  <Spinner className="h-3.5 w-3.5" /> 생성 중
                </span>
              )}
              {slot ? (
                <>
                  <button
                    onClick={() => setRequesting(true)}
                    disabled={blocked}
                    className="flex items-center gap-1 rounded-full border bg-white px-3 py-1 text-xs text-gray-700 hover:bg-gray-100 disabled:opacity-40"
                  >
                    <PencilIcon className="h-3.5 w-3.5" />
                    요청하며 다시 생성
                  </button>
                  <button
                    onClick={() => onGenerate()}
                    disabled={blocked}
                    title="이 Pod만 다시 생성"
                    aria-label={`${slotName} 다시 생성`}
                    className="flex h-7 w-7 items-center justify-center rounded-full border bg-white text-gray-600 hover:bg-gray-100 hover:text-gray-900 disabled:opacity-40"
                  >
                    <RefreshIcon className="h-3.5 w-3.5" />
                  </button>
                </>
              ) : (
                <button
                  onClick={() => onGenerate()}
                  disabled={blocked}
                  className="flex items-center gap-1 rounded-full bg-primary px-3 py-1 text-xs font-semibold text-white hover:bg-primary-hover disabled:opacity-40"
                >
                  <SparkleIcon className="h-3.5 w-3.5" />이 Pod 생성
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {slot && slot.stale.length > 0 && !generating && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <ul className="space-y-0.5">
            {slot.stale.map((note) => (
              <li key={note}>· {note}. 필요하면 이 Pod만 다시 생성하세요.</li>
            ))}
          </ul>
          <button onClick={onKeep} className="rounded-full border border-amber-300 bg-white px-3 py-1 hover:bg-amber-100">
            지금 이미지 그대로 쓰기
          </button>
        </div>
      )}

      {requesting && onGenerate && (
        <div className="mt-3">
          <RequestBox
            placeholder={`${slotName} 이미지 3안에 모두 반영할 요청. 예: 밤 장면으로, 사람 없이 제품만, 더 따뜻한 색감`}
            submitLabel="요청 반영해 3안 다시 생성"
            busy={busyKey === slotName}
            disabled={blocked}
            onSubmit={async (feedback) => {
              if (await onGenerate(feedback)) setRequesting(false);
            }}
            onCancel={() => setRequesting(false)}
          />
        </div>
      )}

      {!slot ? (
        title &&
        (generating ? (
          <div className="mt-4 grid gap-4 md:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <PendingCard key={i} />
            ))}
          </div>
        ) : (
          <p className="mt-3 rounded-lg bg-gray-100 p-4 text-sm text-gray-500">아직 생성하지 않았습니다.</p>
        ))
      ) : (
        <div className="mt-4 grid gap-4 md:grid-cols-3">
          {slot.options.map((option, i) => {
            const selected = slot.selected === i;
            const edit = (selected ? slot.edited : (slot.kept_edits[i] ?? null)) as CardOption | null;
            return (
              <div key={i} className="flex flex-col gap-2">
                <OptionCard
                  index={i}
                  step={step}
                  option={edit ?? (option as CardOption)}
                  original={edit ? (option as CardOption) : null}
                  selected={selected}
                  disabled={selectDisabled}
                  onSelect={() => !selected && onSelect(i)}
                />
                {step === "image" &&
                  (revising === i ? (
                    <RequestBox
                      placeholder="이 이미지에서 고칠 점. 예: 배경을 더 밝게, 손을 빼 주세요, 컵을 치워 주세요"
                      submitLabel="이 이미지 수정"
                      busy={busyKey === `${slotName}#${i}`}
                      disabled={blocked}
                      onSubmit={async (request) => {
                        if (await onRevise(i, request)) setRevising(null);
                      }}
                      onCancel={() => setRevising(null)}
                    />
                  ) : (
                    <button
                      onClick={() => setRevising(i)}
                      disabled={blocked}
                      className="flex items-center justify-center gap-1 rounded-lg py-1.5 text-xs text-gray-500 hover:bg-gray-100 hover:text-gray-900 disabled:opacity-40"
                    >
                      <PencilIcon className="h-3.5 w-3.5" />이 이미지 수정 요청
                    </button>
                  ))}
              </div>
            );
          })}
          {generating && Array.from({ length: slot.pending }, (_, i) => <PendingCard key={`pending-${i}`} />)}
        </div>
      )}
      {slot && slot.failures.length > 0 && (
        <div className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
          <p className="font-medium">{slot.failures.length}개 안을 만들지 못했습니다</p>
          <ul className="mt-1 list-disc pl-4">
            {slot.failures.map((failure) => (
              <li key={failure}>
                <ErrorText message={failure} />
              </li>
            ))}
          </ul>
        </div>
      )}

      {slot?.selected != null && chosen && step === "copy" && (
        <CopyReviseBox
          key={`revise-${slot.selected}`}
          content={chosen.content as CopyOption}
          busy={busyKey === slotName}
          disabled={blocked}
          onSubmit={(pods, request) => onRevise(slot.selected!, request, pods)}
        />
      )}
      {slot?.selected != null && chosen && step === "copy" && (
        <CopyEditBox
          key={slot.selected}
          content={chosen.content as CopyOption}
          disabled={selectDisabled}
          onSave={(edited) => onSelect(slot.selected!, edited)}
        />
      )}
      {slot?.selected != null && chosen && step === "pod" && (
        <PodEditBox
          key={slot.selected}
          content={chosen.content as PodOption}
          disabled={selectDisabled}
          onSave={(edited) => onSelect(slot.selected!, edited)}
        />
      )}
    </div>
  );
}
