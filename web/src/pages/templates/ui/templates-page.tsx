import { HydrationBoundary, dehydrate } from "@tanstack/react-query";
import { getListFeedbackQueryOptions } from "@/shared/api/generated/endpoints/feedback/feedback";
import { getDefaultProfileQueryOptions } from "@/shared/api/generated/endpoints/profiles/profiles";
import {
  getGetTemplateQueryOptions,
  getListProfileVersionsQueryOptions,
  getListTemplatesQueryOptions,
} from "@/shared/api/generated/endpoints/templates/templates";
import { getServerQueryClient, orLogin, serverRequestOptions } from "@/shared/server";
import { TemplateProfile } from "@/widgets/template-profile";

export async function TemplatesPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const { id } = await searchParams;
  const client = getServerQueryClient();
  const request = await serverRequestOptions();
  const [templates] = await Promise.all([
    orLogin(client.fetchQuery(getListTemplatesQueryOptions({ request }))),
    client.prefetchQuery(getDefaultProfileQueryOptions({ request })),
  ]);
  const requested = id && /^\d+$/.test(id) ? Number(id) : null;
  const templateId = requested ?? templates[0]?.id ?? null;
  if (templateId !== null) {
    await Promise.all([
      client.prefetchQuery(getGetTemplateQueryOptions(templateId, { request })),
      client.prefetchQuery(getListProfileVersionsQueryOptions(templateId, { request })),
      client.prefetchQuery(getListFeedbackQueryOptions({ template_id: templateId, status: "open" }, { request })),
    ]);
  }
  return (
    <main className="mx-auto max-w-6xl px-6 py-8">
      <HydrationBoundary state={dehydrate(client)}>
        <TemplateProfile templateId={requested} />
      </HydrationBoundary>
    </main>
  );
}
