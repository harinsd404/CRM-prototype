"use client";

import dynamic from "next/dynamic";
import { useGetRun } from "@/shared/api/generated/endpoints/runs/runs";
import { useSearchParams } from "@/shared/lib";
import { ErrorMessage, Spinner } from "@/shared/ui";

const Loading = () => (
  <div className="flex justify-center py-24">
    <Spinner className="h-6 w-6 text-gray-400" />
  </div>
);

const InputForm = dynamic(() => import("@/widgets/input-form").then((m) => m.InputForm), { ssr: false, loading: Loading });

export function RunNewForm() {
  const params = useSearchParams();
  const from = params.get("from");
  const clearPersona = params.get("persona") === "clear";
  const source = useGetRun(from ?? "", { query: { enabled: !!from } });

  if (!from) return <InputForm key="new" initial={null} />;
  if (source.error) return <ErrorMessage message={source.error.message} onClose={() => null} onRetry={() => source.refetch()} />;
  if (!source.data) return <Loading />;
  const input = clearPersona ? { ...source.data.input, persona: "" } : source.data.input;
  return <InputForm key={`${from}-${clearPersona}`} initial={input} />;
}
