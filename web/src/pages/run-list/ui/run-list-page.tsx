import { HydrationBoundary, dehydrate } from "@tanstack/react-query";
import { getListRunsQueryOptions } from "@/shared/api/generated/endpoints/runs/runs";
import { getServerQueryClient, serverRequestOptions } from "@/shared/server";
import { RunListTable } from "@/widgets/run-list-table";

export async function RunListPage() {
  const client = getServerQueryClient();
  await client.prefetchQuery(getListRunsQueryOptions({ request: await serverRequestOptions() }));
  return (
    <main className="mx-auto max-w-6xl px-6 py-8">
      <HydrationBoundary state={dehydrate(client)}>
        <RunListTable />
      </HydrationBoundary>
    </main>
  );
}
