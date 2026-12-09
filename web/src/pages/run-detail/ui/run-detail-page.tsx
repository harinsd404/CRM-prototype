import { HydrationBoundary, dehydrate } from "@tanstack/react-query";
import { getGetRunQueryOptions } from "@/shared/api/generated/endpoints/runs/runs";
import { getServerQueryClient, serverRequestOptions } from "@/shared/server";
import { RunWorkspace } from "./run-workspace";

export async function RunDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const client = getServerQueryClient();
  await client.prefetchQuery(getGetRunQueryOptions(id, { request: await serverRequestOptions() }));
  return (
    <HydrationBoundary state={dehydrate(client)}>
      <RunWorkspace runId={id} />
    </HydrationBoundary>
  );
}
