import { HydrationBoundary, dehydrate } from "@tanstack/react-query";
import { feedbackParams, parseFeedbackFilter } from "@/entities/feedback";
import { getListFeedbackQueryOptions } from "@/shared/api/generated/endpoints/feedback/feedback";
import { getListTemplatesQueryOptions } from "@/shared/api/generated/endpoints/templates/templates";
import { getServerQueryClient, serverRequestOptions } from "@/shared/server";
import { FeedbackBoard } from "@/widgets/feedback-board";

type SearchParams = Record<string, string | string[] | undefined>;

export async function FeedbackPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const filter = parseFeedbackFilter((key) => {
    const value = params[key];
    return Array.isArray(value) ? value[0] : value;
  });
  const client = getServerQueryClient();
  const request = await serverRequestOptions();
  await Promise.all([
    client.prefetchQuery(getListTemplatesQueryOptions({ request })),
    client.prefetchQuery(getListFeedbackQueryOptions(feedbackParams(filter), { request })),
  ]);
  return (
    <main className="mx-auto max-w-6xl px-6 py-8">
      <HydrationBoundary state={dehydrate(client)}>
        <FeedbackBoard />
      </HydrationBoundary>
    </main>
  );
}
