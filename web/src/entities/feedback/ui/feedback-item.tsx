"use client";

import { formatDateTime } from "@/shared/lib";
import Link from "next/link";
import { useState } from "react";
import { FEEDBACK_SOURCE_LABELS, FEEDBACK_STATUS_LABELS, FEEDBACK_STEP_LABELS, type Feedback } from "../model/labels";

interface Props {
  feedback: Feedback;
  showRun?: boolean;
  onStatus?: (status: Feedback["status"]) => void;
  onDelete?: () => void;
  runHref?: string;
}
const STATUS_STYLES: Record<Feedback["status"], string> = {
  open: "bg-primary-soft text-primary",
  applied: "bg-success-soft text-success",
  dismissed: "bg-gray-100 text-gray-500",
};

const formatDate = formatDateTime;

export function FeedbackItem({ feedback: f, showRun, onStatus, onDelete, runHref }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <li className="space-y-1.5 py-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
        <span className={`rounded px-1.5 py-0.5 font-medium ${STATUS_STYLES[f.status]}`}>{FEEDBACK_STATUS_LABELS[f.status]}</span>
        <span className="font-medium text-gray-700">
          {FEEDBACK_STEP_LABELS[f.step]}
          {f.pod && ` · ${f.pod}`}
        </span>
        <span className="text-gray-400">{FEEDBACK_SOURCE_LABELS[f.source]}</span>
        <span className="text-gray-400">
          {showRun && `${f.username} · `}
          {formatDate(f.created_at)}
        </span>
      </div>
      <p className="whitespace-pre-wrap text-sm">{f.content}</p>
      {showRun && (
        <p className="text-xs text-gray-500">
          {f.template_name ?? "템플릿 없음"} · 페르소나 "{f.persona}"
          {runHref && (
            <Link href={runHref} className="ml-2 text-primary hover:underline">
              실행 열기
            </Link>
          )}
        </p>
      )}
      <div className="flex flex-wrap gap-3 text-xs">
        {f.context && (
          <button onClick={() => setOpen(!open)} className="text-gray-500 hover:text-gray-900">
            {open ? "당시 결과 접기" : "당시 결과 보기"}
          </button>
        )}
        {onStatus && f.status !== "applied" && (
          <button onClick={() => onStatus("applied")} className="text-gray-500 hover:text-success">
            반영함
          </button>
        )}
        {onStatus && f.status !== "dismissed" && (
          <button onClick={() => onStatus("dismissed")} className="text-gray-500 hover:text-gray-900">
            보류
          </button>
        )}
        {onStatus && f.status !== "open" && (
          <button onClick={() => onStatus("open")} className="text-gray-500 hover:text-primary">
            다시 열기
          </button>
        )}
        {onDelete && f.mine && (
          <button onClick={onDelete} className="text-gray-500 hover:text-danger">
            삭제
          </button>
        )}
      </div>
      {open && <pre className="whitespace-pre-wrap rounded-lg bg-gray-50 p-2.5 text-xs text-gray-600">{f.context}</pre>}
    </li>
  );
}
