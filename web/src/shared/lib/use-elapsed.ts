"use client";

import { useEffect, useState } from "react";

export function useElapsed(key: string | null) {
  const [tick, setTick] = useState({ key: null as string | null, at: 0, now: 0 });
  useEffect(() => {
    if (!key) return;
    const at = Date.now();
    const update = () => setTick({ key, at, now: Date.now() });
    const first = window.setTimeout(update, 0);
    const timer = window.setInterval(update, 1000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [key]);
  return key && tick.key === key ? Math.max(0, Math.floor((tick.now - tick.at) / 1000)) : 0;
}

export function formatElapsed(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
