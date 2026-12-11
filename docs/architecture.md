# 구조와 설계 원칙

구조, 설계 결정, 기술 선택 이유를 한곳에 모은 문서다. 프론트는 Next.js + FSD(`web/`)다. v1(React + Vite, `frontend/`)은 #94에서 옮기고 지웠다.
흐름 그림은 [flow.md](flow.md), 데이터 구조는 [data-format.md](data-format.md), 처음 계획과 과제 제출본은 [archive/](archive/).

## 1. 설계 원칙

| 원칙 | 내용 | 이유 |
|---|---|---|
| **생성은 AI, 조립은 코드** | 최종 HTML은 P3 규칙을 옮긴 Jinja2 템플릿으로 조립한다 | 디자인 토큰·L1~L5 정의는 확정 규칙이다. 모델이 HTML을 쓰면 레이아웃이 깨진다 |
| **3안은 방향을 달리해 3번 병렬 호출** | 안마다 angle(예: 직설 / 사용 장면 / 고객 효익)을 준다 | 한 호출에 여러 안을 쓰게 하면 안끼리 비슷해지고 형식이 무너진다 |
| **원본 P1을 단계별로 나눔** | ① `pod.md` → ② `copy.md` → ③ `image_brief.md`. 뒤 단계는 사람이 **고른** 결과를 입력으로 받는다 | 과제가 "POD를 고른 뒤 카피"이고, 한 번에 적게 시킬수록 규칙을 잘 지킨다 |
| **자가 점검 대신 코드 검사** | 글자 수, 헤드카피 유형, 어미 배열, 레이아웃 연속, 스펙 근거 대조를 코드가 하고 카드에 경고로 보인다 | 모델은 "점검했다"고 말할 뿐 실제로 지키지 않는 경우가 많았다 |
| **넘친 것만 다시 줄이기** | 헤드 20자·바디 110자를 넘긴 안만 줄이기 호출. 수치·조건이 빠지면 줄인 결과를 버린다 | 모델은 글자 수를 정확히 세지 못한다 |
| **앞 단계를 고쳐도 뒤 단계는 유지** | 다시 고르거나 고치면 뒤 결과를 남기고 영향받은 Pod에만 `stale` 표시. 다시 *생성*할 때만 초기화 | 이미지까지 만든 뒤 한 줄 고칠 때마다 전부 다시 만들면 시간·비용이 크다. 카피·이미지는 Pod 이름으로 묶여 순서가 바뀌어도 쓸 수 있다 |
| **이미지에 글자를 넣지 않음** | 카피는 HTML 텍스트로 얹는다 | 이미지 모델이 한글을 그리면 오타가 나고 고칠 수 없다 |
| **제품 모양은 공식 사진으로 고정** | 생성·수정 모두 공식 제품 사진을 참조 이미지로 함께 보낸다 | 렌즈 수·색·형태를 모델이 지어내지 않게 |
| **폭주는 서버가 막음** | 실행당 작업 1개(409), 생성 1분 10회(429), 이미지 하루 100장(재시도 포함, 생성 전에 계산해 거절) | 버튼 잠금은 새로고침·다른 탭·스크립트에 효과가 없다 |
| **API 계약은 백엔드가 원본** | FastAPI의 OpenAPI 스키마에서 프론트 타입·요청 함수·Query 훅을 생성한다 | 타입을 손으로 복제하면 백엔드와 어긋난다 |

## 2. 시스템 구성

```
브라우저 → Cloudflare (ptk-d2a.insert.team/park)
        → LXC ptkorea-d2
           ├─ crm-web.service  Next.js 서버 :7777 (standalone, basePath /park)
           │    ├─ proxy.ts      세션 쿠키 확인 → 없으면 화면을 그리기 전에 /login으로
           │    ├─ 서버 컴포넌트  첫 데이터를 서버에서 받아 Query 캐시로 넘김
           │    └─ rewrite       /park/api/* → 127.0.0.1:8000
           └─ crm.service      FastAPI :8000 (127.0.0.1에만 열림, 워커 1개)
                ├─ /api            auth · runs · templates · feedback · profiles · product-pages · product-images · files
                ├─ data/app.db     SQLite (users · sessions · runs · templates · profile_versions · feedback)
                └─ data/runs/{id}/ 이미지 · html_input.json, data/uploads 올린 사진
        → Vertex AI (회사 GCP, ADC 인증)  텍스트 gemini-3.5-flash · 이미지 gemini-3.1-flash-image
```

- 브라우저는 Next.js 하나만 본다. `/api`도 같은 출처라 세션 쿠키를 그대로 쓰고, FastAPI는 밖에 열지 않는다.
- 생성 진행은 작업이 도는 동안만 2초마다 실행을 다시 읽어 보여 준다. SSE(#48)로 바꾸면 rewrite로 그대로 통과시킨다.
- 이미지 단계의 "전체 다시 생성"·"남은 Pod 생성"은 서버 작업 하나다 (`generate` 본문 `slots`). v1처럼 화면이 Pod마다 요청을 이어 보내거나 대기열을 두지 않는다. 작업이 도는 동안 다른 생성·수정 버튼은 막히고, 선택·그대로 쓰기는 된다.
- 화면은 서버 상태를 따로 복제하지 않는다. API가 실행 전체 상태(`RunState`)를 돌려주고, TanStack Query 캐시가 유일한 사본이다.
- 생성·수정은 백그라운드 작업이다. 요청은 바로 응답하고, 화면은 끝날 때까지 실행을 다시 읽는다 (Cloudflare 100초 제한 대응).
- 실행 저장은 `version` 낙관적 잠금, 작업 잠금은 `run.job` 하나로 관리한다.
- Cloudflare는 전과 같이 7777을 본다. 화면 서버가 그 포트를 이어받고 FastAPI는 안쪽 8000으로 옮겼다. 배포·운영 명령은 [setup.md](setup.md) 6절.
- 세션이 실제로 유효한지는 `(main)/layout.tsx`가 서버에서 `/api/auth/me`로 확인한다 (401이면 `/login`). `proxy.ts`는 쿠키가 있는지만 본다.

## 3. 프론트 구조 (FSD)

[Feature-Sliced Design](https://feature-sliced.design)을 따른다. Next.js App Router의 `app/`은 **라우팅만** 맡고, 화면과 로직은 `src/`의 FSD 레이어에 둔다.

### 3-1. 레이어

위 레이어는 아래 레이어만 가져올 수 있다. 같은 레이어의 다른 slice는 가져오지 않는다.

| 레이어 | 맡는 것 | 이 앱의 slice |
|---|---|---|
| `app` (FSD) | 앱 전체 설정 | `providers`(QueryClient, Hydration), 전역 스타일, 디자인 토큰 |
| `pages` | 화면 하나 = widget 조합 | `login` · `run-list` · `run-step` · `run-final` · `templates` · `feedback` |
| `widgets` | 여러 feature·entity를 묶은 화면 블록 | `step-panel` · `stepper` · `preview-pane` · `page-editor` · `run-list-table` · `input-form` |
| `features` | 사용자 행동 하나 (버튼 → 요청 → 결과) | `select-option` · `revise-request` · `regenerate` · `edit-copy` · `edit-pod-order` · `import-product-page` · `generate-profile` · `approve-proposal` · `crop-image` · `leave-feedback` · `auth` |
| `entities` | 도메인 대상과 그 표시 | `run` · `pod` · `copy` · `image` · `template` · `profile` · `feedback` |
| `shared` | 도메인을 모르는 공용 코드 | `api`(Orval 생성 코드, axios 인스턴스) · `ui`(Button, Dialog, Toast, icons) · `lib` · `config` |

- slice는 `index.ts`(public API)로만 밖에 내보낸다. 다른 slice의 내부 파일을 직접 가져오지 않는다.
- slice 안의 segment(`ui` / `model` / `api` / `lib`)는 필요할 때만 만든다.
- `processes` 레이어는 쓰지 않는다.
- 레이어 규칙은 `steiger`(FSD 린터)와 ESLint import 규칙으로 CI에서 검사한다.

### 3-2. Next.js와 FSD를 함께 두는 방법

`app`·`pages` 이름이 Next.js 폴더와 겹치므로 FSD 공식 가이드대로 둔다.

- Next.js `app/`은 프로젝트 루트에 두고 `page.tsx`, `layout.tsx`, `loading.tsx`, `error.tsx`만 넣는다. 각 파일은 `src/pages`의 화면을 가져와 보여 준다.
- 루트에 빈 `pages/` 폴더(README만)를 두어 Next.js가 `src/pages`를 Pages Router로 읽지 않게 한다.
- `proxy.ts`(Next.js 16에서 `middleware.ts`가 바뀐 이름)는 루트에 둔다.
- 루트 `pages/`가 있으면 Next.js가 `usePathname`·`useSearchParams`를 null 가능 타입으로 준다. 그래서 `shared/lib`의 같은 이름 함수(빈 값으로 바꿈)를 쓴다.

### 3-3. 라우팅

| 경로 | 화면 (`src/pages`) | Next.js 기능 |
|---|---|---|
| `/login` | `login` | `proxy.ts`가 로그인 안 한 요청을 보냄. 로그인 뒤 `?next=`로 돌아감 |
| `/runs` | `run-list` | 서버 컴포넌트에서 목록을 미리 받음 |
| `/runs/new` | `run-new` | `?from=<실행 id>`면 그 입력을 채움, `&persona=clear`면 페르소나만 비움 |
| `/runs/[id]` | `run-detail` | ①②③ 단계 패널, ④ 미리보기·편집, 하단, 피드백 패널. 단계 위치는 `#step-…` |
| `/templates`, `/feedback` | `templates`, `feedback` | 고른 템플릿·필터를 검색 파라미터에 둔다 |

단계별 경로(`/runs/[id]/(pod|copy|image|final)`), 병렬 라우트 `@preview`, 가로채는 라우트(이미지 크게 보기)는 #53 작업 화면 개편에서 나눈다. 이전 단계에서는 v1처럼 한 화면에 둔다.

### 3-4. 데이터 흐름

```
FastAPI OpenAPI 스키마 ──(Orval, 빌드 전 생성)──→ shared/api: 타입 · axios 요청 함수 · Query 훅
                                                       │
서버 컴포넌트 (app/…/page.tsx)                          │
  queryClient.prefetchQuery(생성된 queryOptions)  ←─────┤  axios 인스턴스, 요청 쿠키를 넘김
  <HydrationBoundary state={dehydrate(queryClient)}>    │
                                                       ▼
클라이언트 컴포넌트 (features · widgets)
  useQuery / useMutation (생성된 훅) → 같은 캐시를 이어받아 바로 그림
  mutation 성공 → 응답의 RunState로 캐시 갱신 (setQueryData)
  생성 중 → 2초마다 실행을 다시 읽음 (useRun refetchInterval, run.job이 돌 때만)
```

- **Query 키·캐시 갱신 규칙은 `entities`에** 둔다 (예: `entities/run`이 실행 키와 `RunState` 갱신 함수를 가진다). features는 그 함수를 불러 쓴다.
- **서버 액션은 쓰지 않는다.** 로직은 FastAPI에 있고, 변경 요청은 모두 axios + `useMutation`으로 통일한다.
- **`next/image` 최적화는 쓰지 않는다.** 생성 이미지는 실행 소유자만 읽는 파일이라 최적화 서버를 거치지 않고 `/api/files`에서 바로 받는다.
- 화면 상태는 URL(경로·검색 파라미터)과 컴포넌트 상태로 둔다. 전역 상태 라이브러리는 두지 않는다.

### 3-5. 폴더

```
web/
  app/                       Next.js 라우팅만
    layout.tsx  login/  runs/  templates/  feedback/
    runs/[id]/  layout.tsx  @preview/  (.)images/[pod]/  pod/ copy/ image/ final/
  proxy.ts
  pages/README.md            비워 둠 (Pages Router 방지)
  src/
    app/       providers/ styles/
    pages/     login/ run-list/ run-new/ run-detail/ templates/ feedback/
    widgets/   app-header/ run-list-table/ input-form/ step-panel/ stepper/ preview-pane/ run-footer/
               feedback-panel/ template-profile/ feedback-board/
    features/  auth/ manage-run/ create-run/ import-product-page/ generate-profile/ generate-step/ select-option/
               revise-request/ edit-pod-order/ keep-image/ control-job/ edit-page/ save-template/ leave-feedback/
               edit-profile/ approve-proposal/ restore-profile-version/ update-feedback-status/
    entities/  run/ pod/ copy/ image/ profile/ feedback/
    shared/    api/(generated/, client.ts) server/ ui/ lib/ config/ test/
  orval.config.ts
  next.config.ts             basePath, output: "standalone", rewrites
```

## 4. 기술 스택과 선택 이유

### 4-1. 프론트 (v2)

| 구분 | 선택 | 이유 |
|---|---|---|
| 프레임워크 | Next.js 16 (App Router, Node 서버 `standalone`) | 파일 기반 라우팅·레이아웃·병렬/가로채는 라우트, `proxy.ts` 로그인 확인, 서버 컴포넌트에서 첫 데이터 미리 받기, rewrite로 API 같은 출처 |
| 언어 | TypeScript 7 | 타입 검사는 `pnpm typecheck`(`next typegen` + `tsc`)가 맡는다. `next build`의 검사는 TS 7 API를 아직 못 써서 끈다(`typescript.ignoreBuildErrors`) |
| 스타일 | Tailwind CSS v4 | 빌드 시 CSS 생성, 런타임 비용 없음. 디자인 토큰을 CSS 변수로 |
| 서버 상태 | TanStack Query | 다시 불러오기, 늦은 응답 무시, 생성 중 다시 읽기, 서버 미리 받기(Hydration)를 한 곳에서 |
| HTTP | axios | 인스턴스 하나에 basePath·쿠키·오류 변환을 모음. 서버·클라이언트 공용 |
| API 코드 생성 | Orval | OpenAPI → 타입·axios 함수·Query 훅. 개발할 때만 돌아 번들에 추가되지 않음 |
| 아키텍처 | FSD | 기능 단위(단계, 수정 요청, 템플릿)가 뚜렷해 slice로 나누기 좋고, 레이어 규칙으로 의존 방향을 강제 |
| 테스트 | Vitest + Testing Library + MSW | 컴포넌트·훅 단위 테스트. 요청은 MSW로 가짜 응답 |
| 린트 | ESLint, steiger | FSD 레이어 규칙 검사 |

**넣지 않는 라이브러리**: 번들을 늘리거나 이미 직접 구현한 것과 겹친다.

| 라이브러리 | 이유 |
|---|---|
| React Hook Form, Zod | 서버가 검증하고 타입은 Orval이 만든다. 폼 하나를 위해 약 20KB가 늘어난다 |
| Zustand 등 전역 상태 | 서버 상태는 Query, 화면 상태는 URL·컴포넌트 상태로 충분하다 |
| dnd-kit | Pod 순서 끌기, 이미지 자르기를 직접 구현해 두었다 |
| sonner, lucide | 토스트(되돌리기)와 아이콘을 `shared/ui`에 직접 둔다 |
| shadcn/ui (Radix) | 확인창·모달의 포커스 가두기·Esc를 직접 구현해 두었다. 접근성 처리가 까다로운 컴포넌트가 새로 필요할 때 그 하나만 넣는다 |
| Playwright | E2E 테스트. 번들 영향은 없지만 브라우저 설치·CI 시간이 들어 지금은 두지 않는다 |

### 4-2. 백엔드·AI·운영

| 구분 | 선택 | 이유 |
|---|---|---|
| 백엔드 | FastAPI + uv | 단계별 API(`generate`/`select`/`revise`)로 흐름이 코드에 드러남. OpenAPI 스키마가 프론트 코드 생성의 원본 |
| LLM 연결 | LangChain | `with_structured_output(method="json_schema")`로 안을 스키마대로 받고, 모델 교체는 `.env`만 바꿈 |
| 텍스트 모델 | Vertex AI `gemini-3.5-flash` (thinking low) | 회사 정책상 외부 LLM API 불가, 회사 GCP의 Vertex만 허용. API 키 없이 ADC 인증 |
| 이미지 모델 | Vertex AI `gemini-3.1-flash-image`, 계속 429면 `gemini-2.5-flash-image` | 같은 프로젝트에서 사용 가능, 제품 사진을 참조로 보낼 수 있음. 3개 모델 비교로 채택 (아래) |
| HTML 조립 | Jinja2 | "조립은 코드" 원칙 |
| 저장 | SQLite(`app.db`, WAL) + 실행별 파일 폴더 | 계정·공유 템플릿·피드백이 생기며 JSON 파일에서 옮김. 서버 하나라 별도 DB 서버가 필요 없음 |
| 배포 | Proxmox LXC + systemd(`crm`, `crm-web`) + Cloudflare | 사내 서버 하나, `infra/deploy.sh` 한 번으로 갱신 |
| 테스트·CI | pytest(mock 전체 흐름), GitHub Actions(backend·web·security) | 프롬프트·구조를 바꿔도 흐름이 깨지지 않는지 확인 |
| 품질 평가 | `backend/eval` (골든 입력 8개) | 프롬프트·제품 규칙 변경 전후를 숫자로 비교 |

### 4-3. 모델을 정하기까지

처음엔 오픈 모델(Qwen3-8B) 자체 서빙을 계획했지만 회사 GCP가 GPU 없는 Colab Enterprise(4 vCPU / 16GB)라 시연 속도가 나오지 않았다.
회사 확인 후 Vertex AI Gemini로 바꿨다. 오픈 모델 경로(`LLM_PROVIDER=openai`, Ollama·vLLM)는 코드에 남아 있고 `infra/llm`은 보류 상태다.

이미지 모델은 같은 연출안·같은 제품 사진으로 비교했다. 기준은 **제품 형태(렌즈 수, 색)를 정확히 재현하는가**.

| 모델 | 1장 | 결과 |
|---|---|---|
| `gemini-2.5-flash-image` | — | 제품이 작고 디테일이 흐림 (지금은 대체 모델) |
| **`gemini-3.1-flash-image` (채택)** | 약 11초 | 제품이 크고 선명, 렌즈 수·색 정확 |
| `gemini-3-pro-image` | 약 61초 | 사진 품질은 가장 높지만 렌즈 3개·이전 세대 디자인으로 틀림 |

텍스트는 `gemini-3.1-pro-preview`가 경고는 적었지만(6개 → 1개) 약 6배 느려 flash를 유지했다.

## 5. 백엔드 기능과 코드 위치

| 기능 | 하는 일 | 코드 (`backend/app/`) |
|---|---|---|
| 단계 생성·선택·수정 | ①②③ 3안 생성, 선택·직접 수정, Pod/이미지 단위 수정 요청 | `api/runs.py`(요청 검사), `runs/generation.py` `selection.py`, `steps/pod.py` `copy.py` `image.py`, `steps/base.py` |
| 상태 전이 규칙 | 앞 단계가 바뀌면 뒤 단계에 표시·Pod 순서 맞추기, 작업 전제(basis) 확인 | `runs/transitions.py` |
| 백그라운드 작업 | 작업 잠금, 되돌리기 지점, 취소, 실패 기록 | `runs/jobs.py` (`JobManager`) |
| 텍스트 AI 호출 | 동시 요청 수·시간 제한·재시도·mock을 한곳에서 | `llm.py` (`LLMClient`) |
| 규칙 검사 | `check_pod_plan`, `check_copy`, `check_brief`, 근거 대조 | `steps/*.py`, `core/domain.py` |
| ④ 조립·수정·ZIP | `html_input.json`(P1 [8] 형식) → Jinja2, 시안 수정 미리보기·확정, ZIP(HTML·이미지·폰트·JSON) | `runs/page.py`, `core/render.py`, `templates/crm.html.j2` |
| 링크로 입력 채우기 | 삼성닷컴 주소만 허용, 제품·스펙·구매 3페이지를 읽어 사이트 공통 부분을 걷어내고 AI가 입력 형식으로 정리. 사진은 `images.samsung.com`에서 크기·비율로 거름 | `steps/product_page.py`, `api/product_pages.py` |
| 새 제품 규칙 만들기 | 사진을 올리면 AI가 사진 역할·기기 묘사·제품 상태를 정리 | `steps/profile.py`, `api/profiles.py` |
| 공유 템플릿·버전 | 템플릿 공유, 제품 규칙 버전·되돌리기, 실행을 템플릿으로 저장 | `api/templates.py`, `core/templates.py`, `runs/template.py` |
| 피드백 루프 | 피드백·수정 요청 문장 → AI 개선안 → 승인하면 새 버전 | `steps/improve.py`, `core/feedback.py` |
| 로그인·접근 | 세션 쿠키, 생성 파일은 실행 소유자만 | `api/auth.py`, `api/files.py` |
| 폭주 방지 | 작업 잠금, 분당 생성 상한, 하루 이미지 상한 | `core/guard.py` |

## 6. 운영하며 고친 것 (실측)

| 문제 | 대응 |
|---|---|
| 동시 호출 중 일부가 50분 넘게 응답 없음 | 요청마다 45초 제한(`asyncio.wait_for`), 실패한 안만 다시 시도. 텍스트 동시 6건 |
| 호출 1건 약 12초 | thinking `low`로 약 3초. ① 약 7초, ② 약 12초, ③ 연출안 약 15초 |
| 스펙에 없는 효익을 쓰는 안 | 프롬프트에서 금지 + 근거 구절을 입력 원문과 대조 + 과장 표현만 보정 |
| 헤드카피 20자 초과가 잦음 | 코드가 세고 넘친 것만 줄이기 |
| 이미지 모델 간헐 429 | 동시 1장, 5초·15초 뒤 재시도, 일부만 성공해도 보여줌 |
| 새 이미지 모델이 수 분간 계속 429 | 대체 모델로 생성하고 10분간 새 모델을 건너뜀. 현재 모델은 `/api/health`에 표시 |
| Cloudflare 100초 제한(524) | 생성·수정을 백그라운드 작업으로. 페이지 가져오기·제품 규칙 생성·개선안은 아직 요청 안에서 돈다 |
| 시연 중 이미지 실패 위험 | 잘 나온 이미지를 풀에 저장해 `IMAGE_PROVIDER=pool`로 즉시 전환 |

## 7. 한계 — 사람이 맡는 부분

- 근거 목록에 적지 않은 주장, 바디 첫 문장 구조, 타겟별 금지 어휘는 코드로 완전히 잡지 못한다.
- ③은 Pod별로 따로 만들어 "5개 Pod 전체에서 연출을 섞는다"는 P1 규칙이 자동 보장되지 않는다. 안마다 연출 방향을 달리 줘서 사람이 고를 때 섞는다.
- 이미지의 기기 형태가 실제와 다를 수 있어 최종 선택은 사람이 한다.

이 한계들이 "AI가 안을 만들고 사람이 고르는" 구조를 택한 이유다.

## 8. 레포 폴더

```
backend/
  app/
    main.py config.py llm.py      앱, 설정, LLMClient(텍스트 AI 호출 하나로, 모델 교체 지점)
    api/        auth · runs · templates · feedback · profiles · product_pages · product_images · files
    runs/       transitions(전이 규칙) · jobs(JobManager) · generation · selection · page · template
    core/       domain(도메인 상수) · state(RunState) · store · db · guard · render · prompts · errors
                auth · templates · feedback · profile · image_check · seed
    steps/      base(3안 병렬 + 검사) · pod · copy · image · product_page · profile · improve
    providers/  이미지: placeholder / pool / vertex
    prompts/    단계별 프롬프트, original/(원본 P1·P2·P3)
    templates/  crm.html.j2
  assets/       product/(공식 제품 사진) · image_pool/ · fonts/
  scripts/      add_user · import_runs · save_pool
  eval/         골든 입력·지표·LLM 심사·비교
  tests/        pytest
  data/         app.db · runs/ · uploads/ · usage.json (git 제외)
web/            프론트 (Next.js + FSD, 3절)
infra/          deploy.sh, llm/(vLLM, 보류)
docs/
```
