import { useEffect, useRef, useState } from "react";

type Tone = "primary" | "danger" | "default";
type Choice = { label: string; value: string; tone?: Tone };
type Request = { title?: string; message: string; choices: Choice[]; cancelLabel: string; resolve: (value: string | null) => void };

let show: ((request: Request) => void) | null = null;

export function ask(
  message: string,
  choices: Choice[],
  { title, cancelLabel = "취소" }: { title?: string; cancelLabel?: string } = {},
): Promise<string | null> {
  if (!show) return Promise.resolve(window.confirm(message) ? (choices[0]?.value ?? null) : null);
  return new Promise((resolve) => show?.({ title, message, choices, cancelLabel, resolve }));
}

export async function confirmAction(
  message: string,
  { confirmLabel = "계속", danger = false, title }: { confirmLabel?: string; danger?: boolean; title?: string } = {},
) {
  return (await ask(message, [{ label: confirmLabel, value: "ok", tone: danger ? "danger" : "primary" }], { title })) === "ok";
}

const TONE: Record<Tone, string> = {
  primary: "bg-primary text-white hover:bg-primary-hover",
  danger: "bg-danger-strong text-white hover:bg-danger",
  default: "border bg-white text-gray-700 hover:bg-gray-100",
};

export function ConfirmHost() {
  const [request, setRequest] = useState<Request | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    show = setRequest;
    return () => {
      show = null;
    };
  }, []);

  const close = (value: string | null) => {
    request?.resolve(value);
    setRequest(null);
  };

  useEffect(() => {
    if (!request) return;
    const previous = document.activeElement as HTMLElement | null;
    box.current?.querySelector<HTMLButtonElement>("[data-cancel]")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        request.resolve(null);
        setRequest(null);
      } else if (e.key === "Tab" && box.current) {
        const buttons = [...box.current.querySelectorAll<HTMLButtonElement>("button")];
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const next = (index + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length;
        e.preventDefault();
        buttons[next]?.focus();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      previous?.focus();
    };
  }, [request]);

  if (!request) return null;
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-gray-900/40 px-4" onClick={() => close(null)}>
      <div
        ref={box}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-message"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl"
      >
        {request.title && <h2 className="mb-2 font-semibold text-ink">{request.title}</h2>}
        <p id="confirm-message" className="whitespace-pre-line text-sm text-gray-700">
          {request.message}
        </p>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button data-cancel onClick={() => close(null)} className={`rounded-lg px-4 py-2 text-sm ${TONE.default}`}>
            {request.cancelLabel}
          </button>
          {request.choices.map((choice) => (
            <button
              key={choice.value}
              onClick={() => close(choice.value)}
              className={`rounded-lg px-4 py-2 text-sm font-semibold ${TONE[choice.tone ?? "primary"]}`}
            >
              {choice.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
