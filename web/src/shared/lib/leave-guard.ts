"use client";

import { useEffect, useRef } from "react";
import { confirmAction } from "@/shared/ui";

export function useLeaveWarning(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [active]);
}

const guards = new Set<{ current: string | null }>();

export function useLeaveGuard(message: string | null) {
  const ref = useRef(message);
  useEffect(() => {
    ref.current = message;
  });
  useEffect(() => {
    guards.add(ref);
    return () => {
      guards.delete(ref);
    };
  }, []);
  useLeaveWarning(message !== null);
}

export async function confirmLeave(fallback?: { message: string; confirmLabel: string }) {
  const guard = [...guards].map((g) => g.current).find(Boolean);
  if (guard) return confirmAction(guard, { confirmLabel: "이동하기", danger: true });
  return !fallback || confirmAction(fallback.message, { confirmLabel: fallback.confirmLabel });
}
