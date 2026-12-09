import "server-only";
import { QueryClient } from "@tanstack/react-query";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { API_ORIGIN, REQUEST_PATH_HEADER } from "@/shared/config";
import { ApiError } from "@/shared/api";

export async function serverRequestOptions() {
  const cookie = (await cookies()).toString();
  return { baseURL: API_ORIGIN, headers: cookie ? { cookie } : {} };
}

export const getServerQueryClient = cache(
  () => new QueryClient({ defaultOptions: { queries: { staleTime: 10_000, retry: false } } }),
);

export async function orLogin<T>(promise: Promise<T>): Promise<T> {
  try {
    return await promise;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      const path = (await headers()).get(REQUEST_PATH_HEADER);
      redirect(path ? `/login?next=${encodeURIComponent(path)}` : "/login");
    }
    throw error;
  }
}
