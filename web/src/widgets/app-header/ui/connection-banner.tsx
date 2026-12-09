"use client";

import { useEffect, useSyncExternalStore } from "react";
import { connection } from "@/shared/api";
import { getMe } from "@/shared/api/generated/endpoints/auth/auth";

export function ConnectionBanner() {
  const connected = useSyncExternalStore(connection.subscribe, connection.get, () => true);
  useEffect(() => {
    if (connected) return;
    const timer = window.setInterval(() => getMe().catch(() => null), 5000);
    return () => window.clearInterval(timer);
  }, [connected]);
  if (connected) return null;
  return (
    <p role="status" className="border-t bg-amber-50 px-6 py-2 text-center text-sm text-amber-900">
      서버와 연결이 끊겼습니다. 다시 연결되면 이어서 진행됩니다.
    </p>
  );
}
