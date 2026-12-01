import { useEffect, useState } from "react";

type Notice = { id: number; message: string; undo: () => void };

let show: ((notice: Notice) => void) | null = null;
let nextId = 0;

export function notifyUndo(message: string, undo: () => void) {
  show?.({ id: ++nextId, message, undo });
}

export function UndoToastHost() {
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
  return (
    <div
      role="status"
      className="fixed bottom-6 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-full bg-gray-900 px-5 py-3 text-sm text-white shadow-lg"
    >
      {notice.message}
      <button
        onClick={() => {
          notice.undo();
          setNotice(null);
        }}
        className="font-semibold text-primary-soft underline"
      >
        되돌리기
      </button>
      <button onClick={() => setNotice(null)} aria-label="알림 닫기" className="text-gray-400 hover:text-white">
        ✕
      </button>
    </div>
  );
}
