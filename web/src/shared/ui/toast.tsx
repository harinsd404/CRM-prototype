"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type Action = { label: string; onClick: () => void } | { label: string; href: string };
type Notice = { id: number; message: string; action?: Action };

let show: ((notice: Notice) => void) | null = null;
let nextId = 0;

export function showToast(message: string, action?: Action) {
  show?.({ id: ++nextId, message, action });
}

export const notifyUndo = (message: string, undo: () => void) => showToast(message, { label: "되돌리기", onClick: undo });

const ACTION_CLASS = "font-semibold text-primary-soft underline";

export function ToastHost() {
  const [notice, setNotice] = useState<Notice | null>(null);

  useEffect(() => {
    show = setNotice;
    return () => {
      show = null;
    };
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 6000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  if (!notice) return null;
  const close = () => setNotice(null);
  const action = notice.action;
  return (
    <div
      role="status"
      className="fixed bottom-6 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-full bg-gray-900 px-5 py-3 text-sm text-white shadow-lg"
    >
      {notice.message}
      {action &&
        ("href" in action ? (
          <Link href={action.href} onClick={close} className={ACTION_CLASS}>
            {action.label}
          </Link>
        ) : (
          <button
            onClick={() => {
              action.onClick();
              close();
            }}
            className={ACTION_CLASS}
          >
            {action.label}
          </button>
        ))}
      <button onClick={close} aria-label="알림 닫기" className="text-gray-400 hover:text-white">
        ✕
      </button>
    </div>
  );
}
