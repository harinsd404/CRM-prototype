import { HydrationBoundary, dehydrate } from "@tanstack/react-query";
import { getDefaultProfileQueryOptions } from "@/shared/api/generated/endpoints/profiles/profiles";
import { getGetRunQueryOptions } from "@/shared/api/generated/endpoints/runs/runs";
import { getGetTemplateQueryOptions, getListTemplatesQueryOptions } from "@/shared/api/generated/endpoints/templates/templates";
import { getServerQueryClient, serverRequestOptions } from "@/shared/server";
import { RunNewForm } from "./run-new-form";

export async function RunNewPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { from } = await searchParams;
  const client = getServerQueryClient();
  const request = await serverRequestOptions();
  const runId = typeof from === "string" ? from : null;
  await Promise.all([
    client.prefetchQuery(getListTemplatesQueryOptions({ request })),
    client.prefetchQuery(getDefaultProfileQueryOptions({ request })),
    runId ? client.prefetchQuery(getGetRunQueryOptions(runId, { request })) : null,
  ]);
  const templateId = runId ? client.getQueryData(getGetRunQueryOptions(runId).queryKey)?.input.template_id : null;
  if (templateId != null) await client.prefetchQuery(getGetTemplateQueryOptions(templateId, { request }));
  return (
    <main className="mx-auto max-w-6xl px-6 py-8">
      <HydrationBoundary state={dehydrate(client)}>
        <RunNewForm />
      </HydrationBoundary>
    </main>
  );
}
