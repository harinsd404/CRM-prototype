"use client";

import { useState } from "react";
import type { RunSummary } from "@/shared/api/generated/model";
import { ErrorText } from "@/shared/ui";
import { useUpdateRunSummary } from "../model/use-update-run";

const fieldClass = "rounded-lg border bg-white px-2.5 py-1.5 text-sm";

export function RenameRunForm({ run, onDone }: { run: RunSummary; onDone: () => void }) {
  const [value, setValue] = useState(run.name ?? "");
  const { update, isPending, error } = useUpdateRunSummary();
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        await update(run.id, { name: value }).then(onDone, () => null);
      }}
      className="flex min-w-0 flex-1 flex-wrap items-center gap-2"
    >
      <input
        autoFocus
        value={value}
        maxLength={100}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && onDone()}
        placeholder={run.persona}
        aria-label="작업 이름"
        className={`${fieldClass} min-w-0 flex-1`}
      />
      <button type="submit" disabled={isPending} className="text-sm text-primary hover:underline">
        저장
      </button>
      <button type="button" onClick={onDone} className="text-sm text-gray-500">
        취소
      </button>
      {error && (
        <p className="w-full text-xs text-danger">
          <ErrorText message={error.message} />
        </p>
      )}
    </form>
  );
}
