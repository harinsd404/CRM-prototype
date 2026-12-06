import type {
  Feedback,
  FeedbackFilter,
  FeedbackStatus,
  FeedbackStep,
  ImageCheck,
  ImportedImage,
  Me,
  PageEdit,
  PageImportResult,
  ProductImage,
  ProductProfile,
  ProfileResult,
  ProfileVersion,
  RunInput,
  RunState,
  RunSummary,
  StepContents,
  StepName,
  Template,
  TemplateSummary,
} from "./types";

// 배포 경로(예: /park) 아래에서 열릴 때를 위해 /api 주소 앞에 붙인다. 로컬 개발은 빈 문자열
const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");

/** 서버가 준 /api/... 주소(이미지·업로드 등)에 배포 경로를 붙인다 */
export function withBase<T extends string | null | undefined>(url: T): T {
  return (typeof url === "string" && url.startsWith("/api/") ? `${BASE}${url}` : url) as T;
}

// 로그인이 풀리면(401) 화면이 로그인 창으로 돌아가도록 App이 등록한다
let onUnauthorized: () => void = () => {};
export function setUnauthorizedHandler(handler: () => void) {
  onUnauthorized = handler;
}

let connected = true;
const connectionListeners = new Set<(connected: boolean) => void>();
function setConnected(next: boolean) {
  if (next === connected) return;
  connected = next;
  connectionListeners.forEach((listener) => listener(next));
}
export function onConnectionChange(listener: (connected: boolean) => void) {
  connectionListeners.add(listener);
  return () => {
    connectionListeners.delete(listener);
  };
}

function friendlyError(status: number, detail: string | null, path: string): string {
  if (status === 401 && !path.startsWith("/auth/")) return "로그인이 풀렸습니다. 다시 로그인해 주세요.";
  if (status === 422) return detail?.match(/[가-힣]/) ? detail : `입력 형식이 맞지 않습니다.${detail ? `\n${detail}` : ""}`;
  if (status === 429) return detail ?? "요청이 너무 많습니다. 잠시 뒤 다시 시도해 주세요.";
  if (status === 502 || status === 503 || status === 504)
    return `AI 서버가 바쁘거나 응답이 늦습니다. 잠시 뒤 다시 시도해 주세요.${detail ? `\n${detail}` : ""}`;
  if (status >= 500) return `서버에서 오류가 났습니다. 잠시 뒤 다시 시도해 주세요.${detail ? `\n${detail}` : ""}`;
  return detail ?? `요청을 처리하지 못했습니다. (${status})`;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}/api${path}`, {
      headers: { "Content-Type": "application/json" },
      ...init,
    });
  } catch (err) {
    if (init?.signal?.aborted) throw err; // 화면이 취소한 요청은 연결 끊김이 아니다
    setConnected(false);
    throw new Error(`서버에 연결할 수 없습니다. 인터넷 연결이나 서버 상태를 확인해 주세요.\n${(err as Error).message}`, { cause: err });
  }
  setConnected(res.status !== 502 && res.status !== 503 && res.status !== 504);
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith("/auth/")) onUnauthorized();
    const body = await res.json().catch(() => null);
    const detail = body?.detail;
    // FastAPI 입력 검증 오류(422)는 detail이 배열이다
    const message = Array.isArray(detail) ? detail.map((d) => d.msg).join(", ") : detail;
    throw new Error(friendlyError(res.status, typeof message === "string" ? message : null, path));
  }
  return res.json();
}

const JOB_POLL_MS = 2000;
const JOB_POLL_ERRORS = 10; // 이만큼 연달아 읽기에 실패하면(네트워크 끊김 등) 기다리기를 그만둔다
const JOB_TIMEOUT_MS = 10 * 60 * 1000;
const JOB_TIMEOUT_MESSAGE = "10분이 지나도 끝나지 않았습니다. '생성 중지'를 누른 뒤 다시 시도해 주세요.";

/** 화면이 요청을 취소했는지 (AbortSignal). 이때는 오류로 보여 주지 않는다 */
export const isAbortError = (err: unknown) => (err as Error | null)?.name === "AbortError";

function sleep(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = window.setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/** 서버 작업(run.job)이 끝날 때까지 실행을 다시 읽는다. 성공하면 job이 사라진 실행을, 실패하면 job.error로 오류를 던진다.
 * 생성은 서버에서 계속 돌므로 요청이 Cloudflare 100초 제한에 걸리지 않는다. 중간 결과(이미지 한 장씩)는 useRunPolling이 보여 준다.
 * signal을 취소하면 기다리기만 그만둔다 (서버 작업은 계속 돈다). */
export async function waitForJob(
  started: RunState,
  onStart?: (run: RunState) => void,
  signal?: AbortSignal,
): Promise<RunState> {
  const job = started.job;
  if (!job || job.error) return started;
  onStart?.(started);
  const deadline = Date.now() + JOB_TIMEOUT_MS;
  let failures = 0;
  for (;;) {
    if (Date.now() > deadline) throw new Error(JOB_TIMEOUT_MESSAGE);
    await sleep(JOB_POLL_MS, signal);
    let run: RunState;
    try {
      run = await request<RunState>(`/runs/${started.id}`, { signal });
      failures = 0;
    } catch (err) {
      if (signal?.aborted || ++failures >= JOB_POLL_ERRORS) throw err;
      continue;
    }
    if (run.job?.id !== job.id) return run; // 끝남 (다음 작업이 이미 시작됐어도 이 작업은 끝난 것)
    if (run.job.error) throw new Error(run.job.error);
  }
}

function feedbackQuery(filter: FeedbackFilter) {
  const params = new URLSearchParams();
  if (filter.template === "none") params.set("no_template", "true");
  else if (filter.template != null) params.set("template_id", String(filter.template));
  if (filter.status) params.set("status", filter.status);
  if (filter.source) params.set("source", filter.source);
  const query = params.toString();
  return query ? `?${query}` : "";
}

export const api = {
  login: (username: string, password: string) =>
    request<Me>("/auth/login", { method: "POST", body: JSON.stringify({ username, password }) }),

  logout: () => request<{ ok: boolean }>("/auth/logout", { method: "POST" }),

  me: () => request<Me>("/auth/me"),

  // 내 실행 목록 (최근에 고친 순서)
  listRuns: () => request<RunSummary[]>("/runs"),

  createRun: (input: RunInput) =>
    request<RunState>("/runs", { method: "POST", body: JSON.stringify(input) }),

  getRun: (runId: string, signal?: AbortSignal) => request<RunState>(`/runs/${runId}`, { signal }),

  updateRun: (runId: string, body: { name?: string | null; archived?: boolean }) =>
    request<RunState>(`/runs/${runId}`, { method: "PATCH", body: JSON.stringify(body) }),

  // 제품 템플릿 (모두가 함께 쓴다)
  listTemplates: () => request<TemplateSummary[]>("/templates"),
  getTemplate: (id: number, signal?: AbortSignal) => request<Template>(`/templates/${id}`, { signal }),

  // 실행의 제품명·컬러·Pod·제품 사진을 템플릿으로 저장. template_id를 주면 덮어쓴다
  saveRunAsTemplate: (runId: string, body: { template_id: number | null; name: string | null }) =>
    request<Template>(`/runs/${runId}/template`, { method: "POST", body: JSON.stringify(body) }),

  // 피드백: 실행에서 남기기·보기, 템플릿별 모아 보기(모든 사용자), 상태 바꾸기, CSV
  addFeedback: (runId: string, body: { step: FeedbackStep; pod: string | null; content: string }) =>
    request<Feedback>(`/runs/${runId}/feedback`, { method: "POST", body: JSON.stringify(body) }),
  runFeedback: (runId: string, signal?: AbortSignal) => request<Feedback[]>(`/runs/${runId}/feedback`, { signal }),
  listFeedback: (filter: FeedbackFilter, signal?: AbortSignal) =>
    request<Feedback[]>(`/feedback${feedbackQuery(filter)}`, { signal }),
  setFeedbackStatus: (id: number, status: FeedbackStatus) =>
    request<{ ok: boolean }>(`/feedback/${id}`, { method: "PATCH", body: JSON.stringify({ status }) }),
  deleteFeedback: (id: number) => request<{ ok: boolean }>(`/feedback/${id}`, { method: "DELETE" }),
  feedbackCsvUrl: (filter: FeedbackFilter) => `${BASE}/api/feedback/export${feedbackQuery(filter)}`,

  // 고른 제품 사진의 해상도·장 수·필수 자리 검사 (경고만). profile이 null이면 Fold 기본 프로필
  checkProductImages: (
    product_images: RunInput["product_images"],
    extra_product_images: string[],
    profile: ProductProfile | null,
  ) =>
    request<ImageCheck>("/product-images/check", {
      method: "POST",
      body: JSON.stringify({ product_images, extra_product_images, profile }),
    }),

  // 템플릿 메뉴: 템플릿의 제품 프로필 버전·직접 수정·피드백 개선안
  profileVersions: (templateId: number, signal?: AbortSignal) =>
    request<ProfileVersion[]>(`/templates/${templateId}/profile/versions`, { signal }),
  // 만든 버전 (지금 규칙과 같아 만들지 않았으면 null). base_version 뒤로 다른 사람이 바꿨으면 409
  saveProfile: (templateId: number, profile: ProductProfile, note: string, base_version: number | null) =>
    request<{ version: number | null }>(`/templates/${templateId}/profile`, {
      method: "PUT",
      body: JSON.stringify({ profile, note, base_version }),
    }),
  proposeProfile: (templateId: number) =>
    request<ProfileVersion>(`/templates/${templateId}/profile/propose`, { method: "POST" }),
  activateProfile: (templateId: number, version: number) =>
    request<ProfileVersion>(`/templates/${templateId}/profile/versions/${version}/activate`, { method: "POST" }),
  rejectProfile: (templateId: number, version: number) =>
    request<{ ok: boolean }>(`/templates/${templateId}/profile/versions/${version}/reject`, { method: "POST" }),

  // 제품 프로필: 기본(Fold), 올린 사진으로 AI 생성
  defaultProfile: (signal?: AbortSignal) => request<ProductProfile>("/profiles/default", { signal }),
  importProductPage: (body: { url: string; pods: string[] }) =>
    request<PageImportResult>("/product-pages/import", { method: "POST", body: JSON.stringify(body) }),
  importPageImages: (urls: string[]) =>
    request<ImportedImage[]>("/product-pages/images", { method: "POST", body: JSON.stringify({ urls }) }),
  generateProfile: (body: {
    product_name: string;
    colors: string;
    pods: { name: string; spec: string }[];
    images: string[];
  }) => request<ProfileResult>("/profiles/generate", { method: "POST", body: JSON.stringify(body) }),

  // 입력 화면의 공식 제품 사진 5자리와 기본 사진
  getProductImages: () => request<ProductImage[]>("/product-images"),

  // 사진 파일을 body 그대로 보낸다. 받은 name을 RunInput.product_images에 넣는다
  upload: (file: File) =>
    request<{ name: string; url: string }>("/uploads", {
      method: "POST",
      headers: { "Content-Type": file.type },
      body: file,
    }),

  // slot을 주면 그 슬롯(이미지 단계의 Pod 하나)만 다시 생성한다. feedback은 모든 안에 반영할 사람의 수정 요청.
  // 서버는 작업만 시작하고 바로 응답하므로, 작업이 끝날 때까지 기다렸다가 끝난 실행을 돌려준다
  generate: async (
    runId: string,
    step: StepName,
    slot?: string,
    feedback?: string,
    onStart?: (run: RunState) => void,
    signal?: AbortSignal,
  ) =>
    waitForJob(
      await request<RunState>(
        `/runs/${runId}/steps/${step}/generate${slot ? `?slot=${encodeURIComponent(slot)}` : ""}`,
        { method: "POST", body: JSON.stringify({ feedback: feedback ?? null }), signal },
      ),
      onStart,
      signal,
    ),

  // 고른 안의 일부를 요청대로 고친다. 이미지: 그 이미지를 고친 새 안 추가 / 카피: pods에 적은 Pod만(전체 가능) 다시 쓰기
  revise: async (
    runId: string,
    step: StepName,
    body: { slot: string; index: number; request: string; pods?: string[] },
    onStart?: (run: RunState) => void,
    signal?: AbortSignal,
  ) =>
    waitForJob(
      await request<RunState>(`/runs/${runId}/steps/${step}/revise`, { method: "POST", body: JSON.stringify(body), signal }),
      onStart,
      signal,
    ),

  undo: (runId: string) => request<RunState>(`/runs/${runId}/undo`, { method: "POST" }),

  cancelJob: (runId: string) => request<RunState>(`/runs/${runId}/job/cancel`, { method: "POST" }),

  // edited의 형식은 백엔드가 단계별 스키마로 검증한다 (틀리면 422)
  select: (runId: string, step: StepName, slot: string, index: number, edited?: StepContents[StepName]) =>
    request<RunState>(`/runs/${runId}/steps/${step}/select`, {
      method: "POST",
      body: JSON.stringify({ slot, index, edited: edited ?? null }),
    }),

  // 앞 단계가 바뀌었다는 표시를 지우고 지금 이미지를 그대로 쓴다
  keepImage: (runId: string, slot: string) =>
    request<RunState>(`/runs/${runId}/steps/image/slots/${encodeURIComponent(slot)}/keep`, { method: "POST" }),

  render: (runId: string) => request<RunState>(`/runs/${runId}/render`, { method: "POST" }),

  // ④ 시안 수정: 저장하지 않고 적용해 본 실행(html = 그 시안) / 확정해서 ①②③에 저장
  previewPage: (runId: string, edit: PageEdit) =>
    request<RunState>(`/runs/${runId}/page/preview`, { method: "POST", body: JSON.stringify(edit) }),
  savePage: (runId: string, edit: PageEdit) =>
    request<RunState>(`/runs/${runId}/page`, { method: "POST", body: JSON.stringify(edit) }),

  // 최종 시안 ZIP (index.html + images/ + fonts/ + html_input.json)
  downloadUrl: (run: RunState) => `${BASE}/api/runs/${run.id}/download?v=${encodeURIComponent(run.updated_at)}`,

  previewUrl: (run: RunState) => `${BASE}/api/runs/${run.id}/preview?v=${encodeURIComponent(run.updated_at)}`,
};
