import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api";
import type { RunState } from "./types";
import { confirmAction } from "./components/ConfirmDialog";

/** 생성이 도는 동안 실행을 주기적으로 다시 읽는다. 이미지는 한 장씩 끝나는 대로 저장되므로 바로 화면에 나온다.
 *  늦게 도착한 읽기 결과가 더 최신 실행을 덮지 않도록 updated_at이 더 새로울 때만 반영한다. */
export function useRunPolling(active: boolean, run: RunState, onChange: (run: RunState) => void) {
  const latest = useRef(run);
  latest.current = run;
  const notify = useRef(onChange);
  notify.current = onChange;
  useEffect(() => {
    if (!active) return;
    let stopped = false;
    const timer = window.setInterval(async () => {
      const polled = await api.getRun(latest.current.id).catch(() => null);
      // 그 사이 다른 실행으로 바뀌었으면 이전 실행의 응답은 버린다
      if (!stopped && polled && polled.id === latest.current.id && polled.updated_at > latest.current.updated_at)
        notify.current(polled);
    }, POLL_INTERVAL_MS);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [active]);
}

const POLL_INTERVAL_MS = 2000;

/** 마지막 요청만 반영한다. next()로 새 signal을 받으면 앞 요청은 취소되고, 화면이 사라질 때도 취소된다.
 *  취소된 요청은 AbortError로 끝나므로 오류 처리에서 signal.aborted를 보고 건너뛴다. */
export function useLatestRequest() {
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => current.current?.abort(), []);
  return useMemo(
    () => ({
      next: () => {
        current.current?.abort();
        current.current = new AbortController();
        return current.current.signal;
      },
      cancel: () => current.current?.abort(),
    }),
    [],
  );
}

/** 생성 중에 탭을 닫거나 새로고침하면 브라우저가 한 번 묻는다. 이미지 Pod별 생성은 화면이 차례로 요청하므로 끊기면 멈춘다. */
export function useLeaveWarning(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [active]);
}

export function useElapsed(key: string | null) {
  const [start, setStart] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!key) return;
    setStart(Date.now());
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [key]);
  return Math.max(0, Math.floor((now - start) / 1000));
}

const leaveGuards = new Set<{ current: string | null }>();

export function useLeaveGuard(message: string | null) {
  const ref = useRef(message);
  ref.current = message;
  useEffect(() => {
    leaveGuards.add(ref);
    return () => {
      leaveGuards.delete(ref);
    };
  }, []);
  useLeaveWarning(message !== null);
}

export async function confirmLeave(fallback?: { message: string; confirmLabel: string }) {
  const guard = [...leaveGuards].map((g) => g.current).find(Boolean);
  if (guard) return confirmAction(guard, { confirmLabel: "이동하기", danger: true });
  return !fallback || confirmAction(fallback.message, { confirmLabel: fallback.confirmLabel });
}

export function useEditDraft<T>(saved: T, onSaved: () => void) {
  const [value, setValue] = useState(saved);
  const [base, setBase] = useState(saved);
  const savedKey = JSON.stringify(saved);
  const valueKey = JSON.stringify(value);
  const baseKey = JSON.stringify(base);
  const notifySaved = useRef(onSaved);
  notifySaved.current = onSaved;
  useEffect(() => {
    if (savedKey === baseKey) return;
    if (valueKey === savedKey && valueKey !== baseKey) notifySaved.current();
    if (valueKey === baseKey || valueKey === savedKey) {
      setValue(JSON.parse(savedKey) as T);
      setBase(JSON.parse(savedKey) as T);
    }
  }, [savedKey]);
  return {
    value,
    setValue,
    changed: valueKey !== savedKey,
    outdated: savedKey !== baseKey && valueKey !== savedKey,
    reload: () => {
      setValue(saved);
      setBase(saved);
    },
  };
}
