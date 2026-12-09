"use client";

export function splitError(message: string) {
  const [summary, ...rest] = message.split("\n");
  return { summary, detail: rest.join("\n").trim() };
}

export function ErrorText({ message }: { message: string }) {
  const { summary, detail } = splitError(message);
  return (
    <>
      {summary}
      {detail && (
        <details className="mt-1 text-xs opacity-80">
          <summary className="cursor-pointer select-none">자세히</summary>
          <p className="mt-1 whitespace-pre-wrap break-all">{detail}</p>
        </details>
      )}
    </>
  );
}

export function ErrorMessage({
  message,
  onClose,
  onRetry,
}: {
  message: string;
  onClose: () => void;
  onRetry?: () => void;
}) {
  return (
    <div role="alert" className="mt-3 flex items-start gap-3 rounded-lg bg-danger-soft p-3 text-sm text-danger-strong">
      <div className="min-w-0 flex-1">
        <ErrorText message={message} />
      </div>
      {onRetry && (
        <button
          onClick={() => {
            onClose();
            onRetry();
          }}
          className="shrink-0 rounded-lg border border-current bg-white px-2.5 py-0.5 text-xs font-semibold hover:bg-white/60"
        >
          다시 시도
        </button>
      )}
      <button onClick={onClose} aria-label="오류 닫기" className="shrink-0 rounded px-1 leading-none hover:bg-white/60">
        ✕
      </button>
    </div>
  );
}
