import axios, { AxiosError, type AxiosRequestConfig } from "axios";
import { BASE_PATH } from "@/shared/config";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function friendlyError(status: number, detail: string | null, path: string): string {
  if (status === 401 && !path.includes("/api/auth/")) return "로그인이 풀렸습니다. 다시 로그인해 주세요.";
  if (status === 422) return detail?.match(/[가-힣]/) ? detail : `입력 형식이 맞지 않습니다.${detail ? `\n${detail}` : ""}`;
  if (status === 429) return detail ?? "요청이 너무 많습니다. 잠시 뒤 다시 시도해 주세요.";
  if (status === 502 || status === 503 || status === 504)
    return `AI 서버가 바쁘거나 응답이 늦습니다. 잠시 뒤 다시 시도해 주세요.${detail ? `\n${detail}` : ""}`;
  if (status >= 500) return `서버에서 오류가 났습니다. 잠시 뒤 다시 시도해 주세요.${detail ? `\n${detail}` : ""}`;
  return detail ?? `요청을 처리하지 못했습니다. (${status})`;
}

function detailOf(data: unknown): string | null {
  const detail = (data as { detail?: unknown } | null)?.detail;
  if (Array.isArray(detail)) return detail.map((d: { msg?: string }) => d.msg).join(", ");
  return typeof detail === "string" ? detail : null;
}

let connected = true;
const listeners = new Set<() => void>();
function setConnected(next: boolean) {
  if (next === connected) return;
  connected = next;
  listeners.forEach((listener) => listener());
}
export const connection = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  get: () => connected,
};

function toLogin() {
  if (typeof window === "undefined" || window.location.pathname.endsWith("/login")) return;
  const next = window.location.pathname.slice(BASE_PATH.length) + window.location.search;
  window.location.href = `${BASE_PATH}/login?next=${encodeURIComponent(next)}`;
}

export const http = axios.create({ baseURL: BASE_PATH, headers: { "Content-Type": "application/json" } });

http.interceptors.response.use(
  (response) => {
    setConnected(true);
    return response;
  },
  (error: AxiosError) => {
    if (axios.isCancel(error)) throw error;
    const path = error.config?.url ?? "";
    const status = error.response?.status;
    if (status === undefined) {
      setConnected(false);
      throw new ApiError(`서버에 연결할 수 없습니다. 인터넷 연결이나 서버 상태를 확인해 주세요.\n${error.message}`, null);
    }
    setConnected(status !== 502 && status !== 503 && status !== 504);
    if (status === 401 && !path.includes("/api/auth/")) toLogin();
    throw new ApiError(friendlyError(status, detailOf(error.response?.data), path), status);
  },
);

export async function request<T>(config: AxiosRequestConfig, options?: AxiosRequestConfig): Promise<T> {
  const response = await http.request<T>({ ...config, ...options });
  return response.data;
}

export type ErrorType<E = unknown> = ApiError & { readonly body?: E };
export type BodyType<B> = B;

export function withBase<T extends string | null | undefined>(url: T): T {
  return (typeof url === "string" && url.startsWith("/api/") ? `${BASE_PATH}${url}` : url) as T;
}

export const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));
