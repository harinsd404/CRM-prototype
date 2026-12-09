"use client";

import { useEffect, useRef, useState, type SetStateAction } from "react";

export function useEditDraft<T>(saved: T, onSaved: () => void) {
  const savedKey = JSON.stringify(saved);
  const [draft, setDraft] = useState({ value: saved, baseKey: savedKey, saves: 0 });
  const valueKey = JSON.stringify(draft.value);

  if (savedKey !== draft.baseKey && (valueKey === draft.baseKey || valueKey === savedKey)) {
    setDraft({ value: saved, baseKey: savedKey, saves: draft.saves + (valueKey === savedKey ? 1 : 0) });
  }

  const notify = useRef(onSaved);
  useEffect(() => {
    notify.current = onSaved;
  });
  useEffect(() => {
    if (draft.saves > 0) notify.current();
  }, [draft.saves]);

  return {
    value: draft.value,
    setValue: (next: SetStateAction<T>) =>
      setDraft((d) => ({ ...d, value: typeof next === "function" ? (next as (prev: T) => T)(d.value) : next })),
    changed: valueKey !== savedKey,
    outdated: savedKey !== draft.baseKey && valueKey !== savedKey,
    reload: () => setDraft((d) => ({ value: saved, baseKey: savedKey, saves: d.saves })),
  };
}
