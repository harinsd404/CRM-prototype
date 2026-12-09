# 프론트엔드 코드 개선안

대상: `frontend/` (React 19 · Vite 8 · TypeScript · Tailwind v4 · pnpm). 범위는 코드 품질이며, 시각 디자인과 UX는 다루지 않는다.
근거는 `frontend/src` 전체와 `package.json`·`vite.config.ts`·`tsconfig.json`, 그리고 계약 확인에 필요한 `backend/app/api/runs.py`·`backend/app/core/state.py`·`backend/app/core/store.py`를 직접 읽고 인용한 것이다. 줄 번호는 읽은 시점 기준이다.

## 1. 한 줄 요약과 현재 구조 진단

**한 줄 요약**: 기능은 빠르게 많이 쌓였지만, "서버 상태를 가져와 화면에 맞추는 일"과 "비동기 작업을 조율하는 일"을 컴포넌트 안에서 손으로 하고 있어 레이스·고아 작업·중복 구현이 생기고 있다. 데이터 계층(라우터·쿼리 캐시·생성 타입)과 UI 기반(Dialog·Button·Field)을 먼저 세우면 큰 컴포넌트는 자연히 쪼개진다.

### 1.1 규모와 구조

- `src/` 7,654줄. 그중 `components/`가 평평한 한 폴더에 40개 파일이 있다. 가장 큰 것은 `StepPanel.tsx` 760, `ColorLineupField.tsx` 624, `PageEditor.tsx` 562, `InputForm.tsx` 479.
- 라우터가 없다. `App.tsx:23-32`가 `?run=` 쿼리를 `replaceState`로 직접 쓰고, "내 작업/새로 만들기/피드백/템플릿" 화면은 `useState<Home>`(`App.tsx:35,43`)에만 있어 URL에 남지 않는다. 뒤로 가기가 앱 밖으로 나간다.
- 상태 라이브러리와 서버 상태 캐시가 없다. `run`은 `App`의 `useState`(`App.tsx:42`) 하나이고, `onChange={setRun}`(`App.tsx:244`)으로 3개의 `StepPanel`과 `HtmlPreview`가 각자 덮어쓴다.
- 데이터 패칭은 컴포넌트 안의 `useEffect + api.xxx().then(setState)`이다. `components/` 안의 `api.` 호출이 54곳이고, 취소(`AbortController`)와 `signal`은 코드 어디에도 없다(`grep AbortController|signal` 결과 없음).
- 폴링은 두 겹이다. `hooks.ts:8-25`의 `useRunPolling`(setInterval 2초)과 `api.ts:92-112`의 `waitForJob`(루프 + setTimeout 2초)이 같은 `GET /runs/{id}`를 따로 부른다.
- 타입은 `types.ts` 426줄을 수동으로 백엔드와 맞춘다. 맞춘다는 주석이 `types.ts:1,23,25,29,44,52,133,141,187,224,252,259,275,305,326,336,344,382`에 흩어져 있다. 상수(`MAX_PODS`, `POD_NAME_MAX`, `HEADLINE_MAX`, `BODY_MAX`, `LAYOUT_RATIOS`, `MAX_EXTRA_PRODUCT_IMAGES`)도 백엔드 값을 복사한 것이다.
- 스타일은 Tailwind 클래스 문자열 직접 사용이다. `className=`이 758회, `fieldClass`가 6개 파일에 각자 정의(`LoginForm.tsx:6`, `SaveTemplateDialog.tsx:13`, `InputForm.tsx:31`, `FeedbackPanel.tsx:9`, `RunList.tsx:25`, `PodsField.tsx:11`), 주요 버튼 클래스(`rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-hover active:bg-primary-pressed`)가 파일마다 복붙되어 있다.
- 오버레이(모달)가 제각각이다. `ConfirmDialog.tsx`, `ImageLightbox.tsx`, `SaveTemplateDialog.tsx`, `ColorLineupField.tsx:543`(`PhotoColorPicker`), `ProductPageImport.tsx:236`(`ZoomOverlay`), `HtmlPreview.tsx:245`(편집 화면), `FeedbackPanel.tsx`가 각각 Esc 처리를 `window.addEventListener("keydown")`로 따로 한다(`keydown` 등록 10곳, `Escape` 비교 10곳).
- 툴링은 `tsc --noEmit && vite build`가 전부다(`package.json`의 `build`). ESLint·Prettier·테스트·CI가 없다(`.github/`에는 이슈·PR 템플릿만 있다). 그런데 소스에는 이미 `eslint-disable react-hooks/exhaustive-deps`가 3곳 있다(`StepPanel.tsx:241`, `ColorLineupField.tsx:518`, `ProductImagesField.tsx:95`). 린터가 없는데 린터 주석만 있다.

### 1.2 잘 되어 있는 것 (유지할 것)

- `ConfirmDialog`의 `ask/confirmAction`처럼 Promise 기반 확인창 API는 호출부가 간결하다. 구현만 바꾸고 API 모양은 유지한다.
- `types.ts`의 `isStepComplete`·`selectedOption`·`selectedPodOrder` 같은 순수 함수는 테스트하기 좋은 형태다.
- `api.ts`의 `friendlyError`로 사용자용 한국어 메시지를 한곳에서 만드는 방향은 맞다. 다만 문자열로 던지는 점이 문제다(P1-7).
- `InputForm`의 임시 저장, `PageEditor`의 실행 취소 스택, 대기열 방식의 이미지 수정 요청 등 UX 의도가 코드에 잘 반영되어 있다. 아래 개선안은 이 동작을 보존하는 것을 전제로 한다.

---

## 2. 문제 목록

표기: 우선순위 P0 = 버그/위험, P1 = 완성도를 크게 올림, P2 = 다듬기. 작업량 S(반나절 이하) / M(1~3일) / L(1주 안팎).

### P0-1. 이미지 생성 중 다른 화면으로 이동해도 요청 루프가 계속 돌고, 끝나면 이전 실행 화면으로 되돌아온다

- 근거
  - `StepPanel.tsx:70-74`: 이동 시 확인 문구가 "이 화면이 이어서 보내던 요청(남은 Pod 생성, 대기 중인 요청)이 **멈춥니다**"라고 약속한다.
  - `StepPanel.tsx:201-225` `generateEachPod`: `for (const [i, pod] of targets.entries())` 안에서 `await api.generate(...)` → `apply(...)` → `await drainQueue()`를 반복한다. 컴포넌트가 언마운트되었는지 확인하는 코드가 없고, 중단 플래그는 사용자가 "생성 중지"를 눌렀을 때만 켜지는 `stopped.current`(`StepPanel.tsx:89-92`)뿐이다.
  - `StepPanel.tsx:83-85` `apply`는 `next.updated_at >= latestRun.current.updated_at`만 보는데, 언마운트 뒤에는 `latestRun`이 갱신되지 않으므로 항상 통과한다. 그러면 `onChange`(= `App`의 `setRun`, `App.tsx:244`)가 호출되어 `run`이 다시 채워진다.
  - `api.ts:92-112` `waitForJob`은 취소할 수 없는 루프(`for(;;)` + `window.setTimeout`)여서 최대 10분(`JOB_TIMEOUT_MS`) 동안 2초마다 `GET /runs/{id}`를 계속 호출한다.
- 왜 문제인가: 사용자는 "이동하기"를 눌러 내 작업 목록으로 갔는데, 첫 Pod 응답이 도착하는 순간 `setRun`이 불려 실행 화면이 다시 뜬다. 또 다음 Pod의 `POST /generate`가 계속 나가서 이미지 생성 비용이 계속 발생한다. 사용자가 중지했다고 믿는 작업이 서버에서 이어지는 것이다.
- 개선안
  1. 근본 해결: Pod별 순차 생성을 클라이언트 루프가 아니라 서버 작업 하나("남은 Pod 전부 생성", `job.slots: string[]`)로 옮긴다. 서버에는 이미 `run.job` 모델과 `/job/cancel`이 있으므로 확장 비용이 작다. 그러면 화면은 job을 구독하기만 하면 되고 화면 이동과 무관하게 동작한다(백엔드 M).
  2. 서버를 바꾸지 않는 임시 처치: 루프를 컴포넌트 밖의 `JobController`(run id 단위 객체)로 옮기고 `AbortController`를 전달한다. `api.request(path, {signal})`, `waitForJob(started, {signal})`로 취소를 관통시키고, 이동 확인에서 "이동하기"를 누르면 `controller.abort()`를 부른다.
  3. 최소 처치: 루프의 각 반복 앞과 `apply` 안에서 `mounted.current`를 확인한다. 다만 이 경우 "서버 작업은 계속 도는 중"이라는 상태가 화면과 어긋나므로 위 1·2가 낫다.
- 작업량: L (1안, 서버 포함) / M (2안)

### P0-2. 확인창 호스트가 단일 슬롯이라 요청이 겹치면 앞 Promise가 영원히 끝나지 않고, 편집 화면 위에서는 포커스와 단축키가 새어 나간다

- 근거
  - `ConfirmDialog.tsx:7,15,36-40`: 모듈 전역 `show` 하나에 `setRequest`를 걸어 두고 `ask()`가 `new Promise((resolve) => show?.({... resolve}))`를 호출한다. 이미 열린 요청이 있는 상태에서 `ask()`가 또 불리면 `setRequest`가 앞 요청을 덮어쓰고, 앞 요청의 `resolve`는 어디서도 호출되지 않는다. 호출한 쪽(`await confirmLeave()` 등, `App.tsx:109-112`, `InputForm.tsx:151-156`)은 영원히 대기한다.
  - `ConfirmDialog.tsx:57-63`의 Tab 포커스 트랩은 `preventDefault`만 하고 전파를 막지 않는다. `HtmlPreview.tsx:97-133`의 편집 화면 핸들러도 `window`의 `keydown`(bubble)에 걸려 있다. 편집 화면에서 "수정 닫기"로 `ask(...)`를 띄운 상태(`HtmlPreview.tsx:80-87`)에서 Tab을 누르면, 확인창 핸들러가 포커스를 옮긴 뒤 편집 화면 핸들러가 `inside`가 false(`editor.contains(document.activeElement)`)라고 판단해 `first.focus()`로 포커스를 편집 화면 쪽으로 빼앗는다. 같은 상태에서 ⌘S/⌘Enter(`HtmlPreview.tsx:106-108`)는 확인창이 떠 있는 동안에도 `applyRef.current?.()`를 실행한다.
  - 확인창을 닫을 때 `previous?.focus()`(`ConfirmDialog.tsx:68`)와 편집 화면의 `opener?.focus()`(`HtmlPreview.tsx:131`)가 서로 다른 시점에 포커스를 되돌려 순서에 따라 결과가 달라진다.
- 왜 문제인가: 사용자 입력 대기가 풀리지 않는 것은 화면 정지와 같다. 편집 화면의 키보드 사용자는 확인창을 조작할 수 없다.
- 개선안
  - 확인창을 네이티브 `<dialog>` + `showModal()`로 구현하고(P1-9), 큐를 둔다.
    ```ts
    // shared/ui/confirm.tsx
    const queue: Pending[] = [];            // ask()는 큐에 쌓고
    function pump() { if (!current && queue.length) setCurrent(queue.shift()!) }  // 하나씩 연다
    ```
  - `showModal()`된 `<dialog>`는 뒤 요소를 inert로 만들고 Esc·포커스 트랩·포커스 복귀를 브라우저가 처리하므로 `HtmlPreview`의 수동 Tab 트랩(`HtmlPreview.tsx:109-126`)과 `ConfirmDialog`의 수동 트랩을 둘 다 지울 수 있다. 편집 화면도 `<dialog>`로 바꾸면 중첩 모달은 브라우저가 스택으로 처리한다.
  - 편집 단축키는 `e.defaultPrevented`와 `document.querySelector("dialog[open]:last-of-type")` 확인으로, 최상위 모달에서만 동작하게 한다.
- 작업량: M

### P0-3. 늦게 도착한 응답이 최신 상태를 덮는 레이스가 곳곳에 있다

`api.ts`에 취소 수단이 없고 컴포넌트마다 "마지막 응답이 이긴다"로 되어 있다. 아래는 실제로 코드에서 확인한 지점이다.

| 위치 | 상황 |
|---|---|
| `App.tsx:76-99` `openRun` | 실행 A를 누른 뒤 응답 전에 "새로 만들기"(`goHome` → `leaveTo`, `App.tsx:114-122`)를 누르면, A 응답이 `setRun(loaded)`로 화면을 뒤집는다. 두 실행을 연달아 눌러도 느린 쪽이 이긴다. |
| `InputForm.tsx:151-193` `applyTemplate` | 템플릿 A→B를 빠르게 고르면 `await api.getTemplate`이 뒤바뀌어 A 내용이 B 선택 상태에 채워진다. 확인창 `confirmAction`(`:154`)도 사이에 끼어 있다. |
| `InputForm.tsx:124-138` | `[initial]` 의존 effect가 취소 없이 `setTemplate/setBaseline/setProfileSource`를 호출한다. |
| `FeedbackPage.tsx:31-34` | 필터를 연달아 바꾸면 `load`가 `setItems(null)` 후 여러 요청을 보내고 마지막 도착이 이긴다. |
| `TemplatesPage.tsx:66-72` | `templateId` 전환 시 `load(templateId)` 세 요청 묶음이 취소되지 않는다. `[templateId, fold]` 의존성에 `load`가 빠져 있어 `fold` 시점에 따라 이전 `draft`를 덮을 수 있다. |
| `FeedbackPanel.tsx:43-45` | `run.updated_at`이 바뀔 때마다 `runFeedback`을 다시 부르는데(이미지 생성 중에는 이미지 한 장마다 바뀐다), 순서 보장이 없다. |
| `ColorLineupField.tsx:481-501` `show` | 사진을 연달아 누르면 `img.onload` 순서가 뒤바뀌어 캔버스와 `current`가 어긋난다. 오류 시(`:499`) `URL.revokeObjectURL`이 호출되지 않아 object URL이 샌다. |
| `App.tsx:320` | 템플릿 저장 후 `api.getRun(run.id).then(setRun)`은 `updated_at` 비교 없이 덮어쓴다(같은 파일의 다른 경로는 비교한다). |

- 개선안: 요청 단위로 `AbortSignal`을 관통시키고(`request(path, {signal})`), 서버 상태는 TanStack Query로 옮긴다(P1-1). 쿼리 키가 바뀌면 이전 요청은 무시되고 취소되므로 위 목록의 대부분이 코드 없이 해결된다. 쿼리로 옮기기 전 임시 처치는 아래 훅 하나다.
  ```ts
  export function useLatestOnly() {          // 마지막 호출만 결과를 반영
    const seq = useRef(0);
    return useCallback(<T,>(p: Promise<T>, apply: (v: T) => void) => {
      const id = ++seq.current;
      p.then((v) => id === seq.current && apply(v));
    }, []);
  }
  ```
- 작업량: M (쿼리 도입과 같이 하면 별도 작업 없음)

---

### P1-1. 서버 상태를 TanStack Query로 옮기고 폴링·재시도·무효화를 선언형으로 만든다

- 근거: 위 1.1의 패칭 현황, 폴링 두 겹(`hooks.ts:8-25`, `api.ts:92-112`), 그리고 아래 구체 문제들.
  - `hooks.ts:16-19` 폴링 콜백이 `async`인데 직전 요청이 끝났는지 확인하지 않는다. 서버가 2초보다 느리면 요청이 겹친다. 실패는 `.catch(() => null)`로 삼키므로 연결이 끊겨도 폴링은 계속 같은 간격으로 시도한다.
  - `hooks.ts:18`과 `StepPanel.tsx:84`는 `updated_at` 문자열을 `>`/`>=`로 비교해 "최신"을 판단한다. 백엔드는 `datetime.now()`(`store.py:122`, 시간대 없음, 마이크로초가 0이면 소수부가 생략됨)를 쓰므로 문자열 비교 규칙에 기대는 것이다. 비교 연산자도 한쪽은 `>`, 한쪽은 `>=`이다.
  - 3개의 `StepPanel`이 각자 `useRunPolling`을 호출하고(`StepPanel.tsx:78`), 응답은 `run` 전체를 새 객체로 `setRun`하므로 폴링 한 번마다 `App` 아래 전체(StepPanel 3개, HtmlPreview, FeedbackPanel)가 다시 그려진다.
- 개선안
  ```ts
  // features/run/queries.ts
  export const runKey = (id: string) => ["run", id] as const;
  export function useRun(id: string) {
    return useQuery({
      queryKey: runKey(id),
      queryFn: ({ signal }) => api.getRun(id, { signal }),
      // job이 도는 동안만 2초, 아니면 폴링 없음. 탭이 숨겨지면 TanStack이 자동으로 줄인다
      refetchInterval: (q) => (q.state.data?.job && !q.state.data.job.error ? 2000 : false),
      // 서버 순서 보장을 위해 updated_at 대신 서버가 주는 revision(정수)으로 비교
      structuralSharing: true,
    });
  }
  export function useGenerate(runId: string, step: StepName) {
    const qc = useQueryClient();
    return useMutation({
      mutationFn: (v: {slot?: string; feedback?: string}) => api.generate(runId, step, v),
      onSuccess: (run) => qc.setQueryData(runKey(runId), run),   // job이 붙은 run → refetchInterval이 켜진다
    });
  }
  ```
  - `waitForJob`은 삭제한다. mutation은 "작업 시작"만 하고, 완료 판정은 `run.job`이 사라지는 것을 쿼리가 본다.
  - 연결 끊김 배너는 `onlineManager`와 `QueryCache`의 `onError`로 대체하고, `api.ts`의 모듈 전역 `connected`/`connectionListeners`(`api.ts:38-50`)와 `App.tsx:49-54`의 5초 `me()` 폴링을 지운다.
  - 선택 상태는 `select`로 잘라 쓴다(예: `useRun(id, {select: r => r.steps.pod})`). 쿼리의 구조적 공유 덕분에 바뀌지 않은 슬롯은 참조가 유지된다.
  - 서버가 `revision: int`(또는 `ETag`)를 주면 `updated_at` 문자열 비교 규칙이 사라진다. 요청 순서 역전은 쿼리 키 단위 캐시로 처리한다.
- 작업량: L

### P1-2. URL 라우팅: 실행·화면 상태를 주소에 둔다

- 근거: `App.tsx:23-32`(쿼리 직접 조작), `App.tsx:35,43`(화면 전환이 state), `App.tsx:114-117`(`replaceState`로 이동하므로 히스토리가 쌓이지 않음), `App.tsx:70-74`(`useEffect([me])`가 `openRun`을 의존성에 넣지 않고 호출). 단계 이동은 `Stepper.tsx`가 `href="#step-pod"` 해시 링크이고, `App.tsx:84-91`에서 `document.querySelector(window.location.hash)`를 부른다. 해시가 `#a:b` 같은 선택자로 해석되지 않는 값이면 `querySelector`가 예외를 던진다.
- 왜 문제인가: 새로고침하면 "피드백"/"템플릿" 화면이 목록으로 돌아간다. 뒤로 가기가 안 된다. `leaveTo`가 해시까지 지워서(`App.tsx:116`) 단계 위치도 잃는다. 실행 링크 공유(팀 도구인 점을 고려하면 필요)가 `?run=`만 된다.
- 개선안
  - React Router 7(데이터 라우터) 또는 TanStack Router. 쿼리 캐시와 함께 쓸 거라면 TanStack Router가 로더·검색 파라미터 타입 안정성에서 유리하지만, 팀 숙련도 기준으로는 React Router도 무방하다.
  - 경로 설계
    ```
    /login
    /runs                   내 작업 (검색·필터는 ?q=&status=&product=)
    /runs/new               입력 폼 (?from=<runId> 로 입력 복제)
    /runs/:runId            실행 화면, #step-image 같은 앵커는 그대로 유지
    /templates/:id?
    /feedback               필터는 ?template=&status=&source=
    ```
  - 이탈 확인(`useLeaveGuard`, `confirmLeave`)은 라우터의 `useBlocker`로 일원화하고, 현재 `leaveGuards` 모듈 전역 `Set`(`hooks.ts:52-70`)을 없앤다.
- 작업량: M

### P1-3. `StepPanel.tsx`(760줄)를 해체하고 작업 오케스트레이션을 컴포넌트 밖으로 뺀다

- 근거: 한 파일에 (a) 레이아웃, (b) 작업 대기열(`QueuedJob`, `queueRef`, `activeRef`, `stopped`, `jobId` — `StepPanel.tsx:60-69`), (c) 서버 작업 감지(`serverJob`, `StepPanel.tsx:76`), (d) 작업 종료 토스트 판정(`StepPanel.tsx:116-125`: 스크롤 위치를 `getBoundingClientRect`로 보고 토스트), (e) 순차 Pod 생성(`:201-225`), (f) 자동 시작(`:236-242`), (g) 하위 컴포넌트 `StepGuide`/`SlotView`/`PendingCard`/`CopyReviseBox`가 모두 있다. 컴포넌트 본문 안에 `schedule`/`exclusive`/`drainQueue`/`runJob`이 서로를 참조하는 클로저로 있어 읽기도 테스트도 어렵다.
  - 상태가 7개 `useState`와 5개 `useRef`로 흩어져 있고, `busy`(`StepPanel.tsx:51`)는 `null | "all" | "missing" | slot | slot#index` 문자열 규약이다(`:35-36`의 주석이 규약 설명이다). 예컨대 `busy === \`${slotName}#${i}\``(`:616`)처럼 문자열을 조립해 비교한다.
  - `autoStart`가 `useEffect(..., [autoStart])`에 `eslint-disable`(`:236-242`)로 걸려 있고, 부모 `App`의 `autoStartRun` state(`App.tsx:47,245-246`)와 ref `autoStarted`가 이중으로 가드한다.
  - 타입 캐스팅이 필요하다: `(slot.edited ?? slot.options[slot.selected]).content as CopyContent`(`:653,662`), `... as PodContent`(`:670`). `SlotState<StepName>`가 단계별 content로 좁혀지지 않는다.
- 개선안: 목표 구조
  ```
  features/run/step/
    StepPanel.tsx            (60줄: 헤더 + <StepBody>)
    StepHeader.tsx           생성/재생성 버튼
    JobBanner.tsx            진행 중 + 경과 시간 + 중지
    UndoBanner.tsx
    SlotView.tsx             (+ SlotQueueList.tsx, StaleNotice.tsx, FailureList.tsx)
    CopyReviseBox.tsx
    PendingCard.tsx
    useStepJobs.ts           대기열·exclusive 실행 (reducer + 테스트)
    jobQueue.ts              순수 reducer: enqueue / dequeue / cancel / stop
  ```
  - 대기열은 `useReducer`로 만든다. 액션은 `enqueue | start | finish | cancel(id) | stopAll`이고 `busy`는 `{kind:"step"|"slot"|"revise", slot?, index?}` 같은 판별 유니온으로 바꾼다. 이 reducer는 순수 함수이므로 Vitest로 "중지하면 대기열이 비워진다", "수정 요청은 생성 중에도 대기열에 쌓인다"를 검증할 수 있다.
  - 대기열을 run 단위 provider(`RunJobsProvider`, `runId` 키)에 두면 `StepPanel`이 언마운트되어도 작업과 취소가 살아 있는 객체가 소유한다(P0-1의 2안).
  - content 타입은 P1-4에서 `Option`을 단계별 판별 유니온으로 만들면 캐스팅이 사라진다.
  - "작업 끝나면 화면 밖일 때만 토스트"(`:116-125`)는 `run.job` 전이를 감지하는 `useJobFinishedNotice(run, step)` 훅 하나로 뽑고, 스크롤 판정은 `IntersectionObserver`로 바꾼다.
- 작업량: L

### P1-4. 타입 중복을 없앤다: FastAPI OpenAPI에서 생성하고, 백엔드의 느슨한 `content`부터 고친다

- 근거
  - `types.ts`가 `backend/app/core/state.py`·`domain.py`·`templates.py`·`feedback.py` 등을 손으로 복제한다(1.1 참조). 각 줄에 "…와 맞춘다"라는 주석이 필요한 것 자체가 동기화 부담의 증거다.
  - 라우트는 이미 `response_model`을 붙이고 있다(`runs.py:91,117,145,189,199,204,351,368,442,471,616,630,731,741`). 즉 OpenAPI 스키마가 이미 나오는 상태다.
  - 단, `backend/app/core/state.py:156` `Option.content: dict[str, Any]`, `:236` `steps: dict[str, StepState]`, `:166` `kept_edits: dict[int, Option]`, `runs.py`의 `PageEdit.items: list[dict[str, Any]]`는 스키마에서 구체 타입이 안 나온다. 이 상태로 생성하면 `content`가 `{[k: string]: unknown}`가 되어 `types.ts`의 `PodContent`/`CopyContent`/`ImageContent`를 대체하지 못한다. 단계별 content는 프론트가 여전히 손으로 쓰게 된다.
  - 문자열 규약에 기댄 파생값도 있다. `OptionCard.tsx:43-45`는 서버가 만드는 `angle` 문자열("N번 수정 · 요청")을 정규식으로 해석해 "어느 안에서 수정했는가"를 알아낸다. `OptionCard.tsx:19-35`의 `countChanges`는 `content: unknown`을 캐스팅한다.
  - 직렬화 차이도 이미 있다: 서버 `kept_edits: dict[int, Option]`은 JSON에서 문자열 키가 되는데, 프론트는 `Record<string, Option>`(`types.ts:123`)으로 받고 `slot.kept_edits?.[i]`(`StepPanel.tsx:599`)로 숫자를 넣어 읽는다. 동작은 하지만 타입이 이를 보증하지 않는다.
- 개선안
  1. 백엔드: `Option`을 단계별 모델로 쪼갠다(`PodOption | CopyOption | ImageOption`, 각각 `content: PodContent` 등, 판별은 `RunState.steps` 필드를 `pod: StepState[PodOption]`처럼 명시). `angle` 문자열 규약은 `revised_from: int | None` 필드로 분리한다. 서버 `Literal`/`Field(max_length=…)` 제약은 OpenAPI에 그대로 실린다.
  2. 프론트: `openapi-typescript`로 `src/shared/api/schema.d.ts`를 생성하고 `openapi-fetch`(또는 현재 `request`를 얇게 유지)로 호출한다.
     ```jsonc
     // package.json
     "gen:api": "openapi-typescript http://localhost:8000/openapi.json -o src/shared/api/schema.d.ts",
     "check:api": "pnpm gen:api && git diff --exit-code src/shared/api/schema.d.ts"
     ```
     CI에서 `check:api`로 드리프트를 막는다(백엔드를 띄우기 어려우면 `python -c "import json;from app.main import app;print(json.dumps(app.openapi()))" > openapi.json`을 커밋해 두고 그 파일을 입력으로 쓴다).
  3. 상수(`MAX_PODS`, `POD_NAME_MAX`, `HEADLINE_MAX`, `BODY_MAX`, `LAYOUT_RATIOS`, `MAX_EXTRA_PRODUCT_IMAGES`, `LAYOUT_DESCRIPTIONS`)는 `GET /api/meta` 하나로 내려받아 쿼리 캐시(`staleTime: Infinity`)에 둔다. 최소한 백엔드 값과 프론트 값이 같은지 비교하는 계약 테스트를 둔다.
  4. 생성하지 않는 표시용 상수(`LAYOUT_SHORT`, `MOOD_LABELS`, 라벨 맵)만 `types.ts`에 남기고 파일명을 `labels.ts`로 바꾼다. `types.ts`에 섞여 있는 함수(`adjustStyle`, `isStepComplete` 등, `types.ts:354-380`)는 `features/run/model.ts`로 옮긴다.
- 작업량: M (백엔드 타입 정리 포함 L)

### P1-5. `api.ts`: 에러를 구조화하고, 타임아웃·취소·응답 검증을 갖춘다

- 근거
  - `api.ts:52-60,62-83`: 에러가 모두 `new Error(한국어 문자열)`이다. 호출부는 `(err as Error).message`로 꺼내 쓰고(22곳), 줄바꿈 뒤를 "자세히"로 나누는 규약(`ErrorMessage.tsx:1-4`의 `splitError`)에 기댄다. 즉 상태 코드·오류 종류를 코드로 구분할 수 없어, 예컨대 409(프로필 동시 수정, `api.ts:174`의 주석)를 다른 오류와 달리 처리하려면 메시지 문자열을 파싱해야 한다.
  - `api.ts:79` 422 처리는 `detail.map((d) => d.msg).join(", ")`로 `loc`를 버린다. 어느 필드인지 알 수 없다. `d`의 타입은 암묵 `any`다.
  - `api.ts:82` 성공 응답에서 `res.json()`이 실패하면(프록시가 200으로 HTML을 주는 경우 등) 원시 `SyntaxError`가 그대로 사용자에게 간다. 빈 본문(204)도 처리하지 못한다.
  - `api.ts:65-68` 모든 요청에 `Content-Type: application/json`을 붙인다(GET 포함). `upload`는 `...init`이 헤더를 통째로 덮는 구조에 기댄다(`api.ts:206-208`). 의도는 맞지만 암묵적이다.
  - 타임아웃이 없다. 서버가 응답하지 않으면 `fetch`가 브라우저 기본 한계까지 대기한다.
  - `api.ts:73` `setConnected(res.status !== 502 && ...)`: 응답 코드로 연결 상태를 추정하고, 모듈 전역 상태 + 리스너 `Set`로 관리한다(`:38-50`). 401 핸들러도 전역 setter(`:33-36`)다. 테스트와 StrictMode 이중 마운트에서 다루기 어렵다.
  - `waitForJob`(`:92-112`)은 연달아 10회 실패(`JOB_POLL_ERRORS`)하면 포기하는데, 이때 에러는 마지막 `request` 오류를 그대로 던져 "생성이 실패했다"처럼 보일 수 있다(실제로는 서버가 계속 도는 중).
- 개선안
  ```ts
  export class ApiError extends Error {
    constructor(readonly status: number, readonly code: ErrorCode, message: string,
                readonly detail?: string, readonly fields?: Record<string, string>) { super(message); }
  }
  export type ErrorCode = "network" | "unauthorized" | "validation" | "conflict" | "rate_limited" | "upstream" | "server" | "unknown";

  async function request<T>(path: string, init: RequestInit & { json?: unknown; timeoutMs?: number } = {}): Promise<T> {
    const signal = AbortSignal.any([init.signal, AbortSignal.timeout(init.timeoutMs ?? 30_000)].filter(Boolean) as AbortSignal[]);
    ...
    if (res.status === 204) return undefined as T;
    const ct = res.headers.get("content-type") ?? "";
    if (!ct.includes("json")) throw new ApiError(res.status, "unknown", "서버 응답을 해석하지 못했습니다.");
  }
  ```
  - 오류 코드를 두면 UI가 `err instanceof ApiError && err.code === "conflict"`로 분기한다. 한국어 메시지 변환(`friendlyError`)은 `errorMessage(err)` 표시 계층으로 옮긴다.
  - 422는 `fields: {"body.persona": "필수 항목입니다"}` 형태로 필드 키를 보존해 `InputForm`의 `missing` 목록과 연결할 수 있게 한다.
  - 연결 상태·401 처리는 모듈 전역 대신 QueryClient의 전역 `onError`(P1-1)로 옮긴다.
  - 업로드는 별도 `upload()` 함수로 헤더 처리를 명시한다. 파일 크기·형식은 서버 호출 전에 확인한다(현재 `ProductImagesField.tsx:46-59`, `ProfileGenerator.tsx:43`은 검사 없이 올린다).
- 작업량: M

### P1-6. 오버레이를 공통 `Dialog` 하나로 통일한다 (접근성 포함)

- 근거(코드 수준 접근성 결함)
  - `role="dialog"`와 `aria-modal`을 쓰면서 포커스 이동·복귀·트랩을 구현하지 않은 곳: `ImageLightbox.tsx:19-26`, `ProductPageImport.tsx:236`(`ZoomOverlay`), `SaveTemplateDialog.tsx:67-75`(Esc만 처리). 열릴 때 포커스가 모달 안으로 가지 않고 Tab이 뒤 페이지로 빠진다.
  - `ColorLineupField.tsx:543`의 `PhotoColorPicker`는 `role`도 `aria-modal`도 없는 `div`이고, Esc는 `window`에 등록(`:511`)되어 있다.
  - 배경 클릭 닫기가 `div onClick`이고 키보드 대안은 Esc뿐이다(`ConfirmDialog.tsx:74`, `SaveTemplateDialog.tsx:67`).
  - `HtmlPreview.tsx:110-126`과 `ConfirmDialog.tsx:57-63`이 같은 포커스 트랩을 각자 구현했고 둘이 충돌한다(P0-2).
  - Esc 처리가 `window.addEventListener("keydown")`에 10곳 흩어져 있어 모달이 중첩되면 모두 반응한다(`ImageLightbox.tsx:14`, `SaveTemplateDialog.tsx:35`, `ProductPageImport.tsx:231`, `FeedbackPanel.tsx:70`, `Glossary.tsx:19`, `ColorLineupField.tsx:511`, `FrameCrop.tsx:277-286` 등). `ConfirmDialog`만 `stopImmediatePropagation`으로 막고 있다(`:54`).
- 개선안: 네이티브 `<dialog>`를 감싼 `Dialog` 프리미티브.
  ```tsx
  // shared/ui/Dialog.tsx
  export function Dialog({ open, onClose, title, children, size = "md" }: Props) {
    const ref = useRef<HTMLDialogElement>(null);
    useEffect(() => {
      const d = ref.current!;
      if (open && !d.open) d.showModal();            // 포커스 트랩·inert·Esc 처리는 브라우저
      if (!open && d.open) d.close();
    }, [open]);
    return <dialog ref={ref} onClose={onClose} onClick={(e) => e.target === ref.current && onClose()}
                   aria-labelledby={id} className="...">{children}</dialog>;
  }
  ```
  `ConfirmHost`, `ImageLightbox`, `ZoomOverlay`, `SaveTemplateDialog`, `PhotoColorPicker`, 편집 화면 모두 이 위에 올린다. 비모달 패널(`FeedbackPanel`, `Glossary`)은 `popover` 속성 또는 `aria-expanded` 패턴으로 둔다.
- 작업량: M

### P1-7. 큰 컴포넌트 분해: `InputForm`, `PageEditor`, `ColorLineupField`, `HtmlPreview`

각 항목은 "현재 책임 → 목표 분리" 형식이다.

**`InputForm.tsx` (479줄)**
- 현재: 임시 저장(`:49-68,95-102,104-122`), 템플릿 로드(`:124-138,151-193`), AI 프로필 반영(`:196-210`), 페이지 가져오기(`:213-239`), 검증(`:256-262`), 제출(`:264-290`)과 렌더링이 한 함수에 있다. state가 13개다.
- 문제점
  - `:99-101`: 입력마다(`fields`/`rows` 변경) `JSON.stringify` 두 번(`:96-97`)과 `localStorage.setItem(JSON.stringify(draft))`가 렌더·effect에서 동기로 실행된다. 긴 스펙을 타이핑할 때 키 입력마다 직렬화한다.
  - `:52-59` `readDraft`가 `JSON.parse(raw) as Draft`로 검증 없이 캐스팅한다. 스키마가 바뀐 이전 임시 저장이 남아 있으면 `restoreDraft`(`:104-118`)에서 `setRows(draft.rows)`에 잘못된 값이 들어가 이후 렌더가 터질 수 있다. 앱 전체에 `ErrorBoundary`가 없으므로(`grep` 결과 없음) 흰 화면이 된다. 문제 데이터는 `localStorage`에 남아 새로고침해도 반복된다.
  - `:256-262` `missing`이 `id: "field-persona"` 같은 문자열을 만들고 `submit`이 `document.getElementById`로 찾는다(`:268`). 입력 컴포넌트와 id 문자열이 암묵 결합이다.
  - `<input required>`(`:357,386,399`)와 `<form noValidate>`(`:293`)가 같이 있어 `required`가 검증 역할을 하지 못하고 의미 정보로만 남는다.
  - 오류(`:461`)는 `role="alert"` 없이 `div`다. `ErrorMessage`와 별개의 구현이다.
- 목표 분리
  ```
  features/input/
    InputForm.tsx                (80줄: 섹션 조립 + submit)
    useInputDraft.ts             localStorage 임시 저장(디바운스 500ms, zod로 검증, 버전 키)
    useTemplatePicker.ts         템플릿 로드 + 취소/최신만 반영
    sections/ TargetSection, ProductSection, PodsSection, ProfileSection, PhotosSection
    validation.ts                missing 계산 (순수 함수 → 테스트)
  ```
  필드 포커스는 `react-hook-form`의 `setFocus`/`errors`나, 최소한 각 섹션이 `ref`를 `forwardRef`로 노출하는 방식으로 바꾼다. 검증은 `zod` 스키마 하나로 폼 검증과 임시 저장 검증을 겸한다.

**`PageEditor.tsx` (562줄)**
- 현재: 편집 상태 4종(`items/texts/images/adjusts`, `:75-78`), 실행 취소 스택(`:84-112`), 미리보기 서버 호출(`:160-181`), 확정(`:212-225`), 단축키(`:115-125`), 카드 렌더링(`:363-559`)이 한 곳에 있다.
- 문제점
  - 렌더 중 ref 대입: `undoRef.current = undo`(`:113-114`), `applyRef.current = canApply ? confirm : null`(`:226`, 그것도 조기 `return null`(`:192`) 뒤). React 19 `react-hooks/refs` 규칙 위반이고, 동시성 렌더에서 값이 어긋날 수 있다. `StepPanel.tsx:81`, `hooks.ts:9-12,78-79`도 같은 패턴이다.
  - `:133-157` 매 렌더마다 `JSON.stringify(items)`, `Object.entries(...).filter`로 `edit`을 다시 계산한다(`editKey`는 이 결과를 다시 직렬화).
  - `:376-382` `<article onClick={() => onFocus(pod)} onFocusCapture=...>`는 비상호작용 요소에 클릭 핸들러다(키보드로 도달 불가). `onFocusCapture`가 이미 보완하고는 있어 실제 영향은 작지만 린트(`jsx-a11y/click-events-have-key-events`)에 걸린다.
  - 레이아웃 선택 버튼(`:421-439`)은 선택된 항목을 `disabled`로 표현한다. 선택 상태가 `aria-pressed`가 아니라 "비활성"으로만 전달되어 스크린 리더에서 현재 선택을 알기 어렵다. 이미지 후보(`:486-508`)와 `CopyReviseBox`의 칩(`StepPanel.tsx:705-733`)도 같다(`aria-pressed` 사용 1곳뿐: 코드 전체 `aria-pressed|aria-selected` 검색 결과가 사실상 없음).
  - 되돌리기 스택에 전체 스냅샷을 넣는다(`:94`). 이미지 조정이 slider로 연속 호출되면 `GROUP_MS`로 묶지만(`:48,93`), `remember()`가 매 호출 `history.current.push`한다는 점에서 상한이 없다.
  - ⌘Z는 처리하지만 shift 조합(다시 실행)은 `:117`에서 명시적으로 제외한다. 버튼 `title="적용 (⌘S)"`(`:345`)의 ⌘S는 `HtmlPreview.tsx:106`에서 처리하는데 `PageEditor`만 보면 알 수 없다. 단축키가 두 파일에 나뉘어 있다.
- 목표 분리
  ```
  features/page-editor/
    PageEditor.tsx               조립만
    usePageEditDraft.ts          useReducer: {items,texts,images,adjusts} + undo/redo 스택 (immer patches 또는 상한 50)
    usePreviewDraft.ts           debounce + AbortSignal로 previewPage (현재 requestId 수동 가드 대체)
    useEditorShortcuts.ts        ⌘Z/⇧⌘Z/⌘S/Esc 한곳, 최상위 dialog에서만 동작
    PodEditCard.tsx, LayoutPicker.tsx (aria-pressed), ImageChoice.tsx, CopyFields.tsx
    editDiff.ts                  edit 계산 (순수 함수, 테스트)
  ```
  `applyRef`는 `forwardRef/useImperativeHandle` 또는 reducer 액션 + `onRegisterApply` 콜백으로 대체한다.

**`ColorLineupField.tsx` (624줄)**
- 현재 한 파일에 색 도메인 로직(`parse/serialize/normalizeHex/guessName/dominantColors`, `:18-102`), 편집 UI, 사진 색 추출 모달(`PhotoColorPicker`, `:460-624`), 읽기 전용 `ColorChips`(`:445`, `App.tsx:16`이 이 큰 파일에서 import)가 있다.
- 문제점
  - `:253-276` `<label>` 안에 `<label>`을 중첩했다(헥스 입력 `label` 안의 색 선택 `label`). HTML에서 허용되지 않는 구조이고 접근 가능한 이름이 불안정하다.
  - `:106` 모듈 로드 시점에 `window.EyeDropper`를 읽는다. SSR/Vitest(node) 환경에서 즉시 `ReferenceError`가 난다. 테스트 도입 시 걸린다.
  - `:352-358` 스와치 버튼에 접근 가능한 이름이 없다(`title`만, 내용은 빈 `button`). `:603-610`의 "많이 쓰인 색" 버튼도 `title={hex}`뿐이다. 캔버스(`:590-596`)는 마우스 전용이라 키보드로 색을 고를 방법이 없다.
  - `:203-217` 칩 `key={color.name}`, `ColorChips`(`:449`)의 `key={row.name}`: 이름이 같으면 중복 키다(편집 폼은 `duplicate`로 막지만 `parse`는 외부 문자열을 그대로 읽는다).
  - 색 값을 `"라벤더 #C8B6E2, 그라파이트"` 문자열 하나에 담아 `parse`/`serialize`로 왕복한다(`:13` 주석의 서버 규칙). 이름에 쉼표가 들어가면 깨진다. 구조화된 배열 `{name, hex}[]`로 서버와 주고받는 것이 맞고, 문자열은 표시·호환용이다.
- 목표 분리
  ```
  features/input/color/
    colors.ts          parse/serialize/normalizeHex/guessName/dominantColors  ← 순수 함수, Vitest
    ColorLineupField.tsx   (칩 목록 + 편집 폼)
    ColorRowEditor.tsx
    PhotoColorPicker.tsx   (Dialog 사용, onload 취소/최신만)
    ColorChips.tsx
  ```
  `colors.ts`는 DOM에 의존하지 않게(`dominantColors`는 `ImageData`를 받도록) 해서 테스트한다.

**`HtmlPreview.tsx` (291줄)**
- 현재 책임: iframe 크기 계산(ResizeObserver 2개, `:35-52`), 편집 모드, 포커스 트랩, 단축키, 스크롤 복원, 렌더 요청이 한곳에 있다.
- 문제점
  - `:278` `frame={frameRef.current}`: 렌더 중에 ref를 읽어 prop으로 넘긴다. iframe이 편집 화면 안에서 새로 마운트(`preview`가 `!editorOpen`/`editorOpen` 분기로 다른 위치에 렌더, `:242,269`)되기 때문에, 첫 렌더에서는 이전 iframe이나 `null`을 넘기고 `onFrameLoad`의 `setFrameVersion`(`:164`)이 일으키는 재렌더 이후에야 올바른 값이 된다. 동작은 하지만 순서에 기대는 우연이다.
  - `:200-209` iframe에 `sandbox`가 없다. 서버 템플릿은 Jinja `autoescape=True`(`backend/app/core/render.py:9`)이므로 현재는 위험이 낮지만, `srcDoc`(`:205`)로 넣는 HTML은 부모와 같은 출처로 실행되어 쿠키(`httponly`라 JS로는 읽기 불가)와 `/api`에 접근할 수 있다. `FrameCrop`이 `contentDocument`에 스타일·이벤트를 직접 주입하려고 같은 출처를 요구하므로 `sandbox="allow-same-origin"`(스크립트 비허용)만 적용하는 방식이 가능하다. 시안 HTML에 스크립트가 필요한지 템플릿(`crm.html.j2`)을 확인해야 한다.
  - `FrameCrop.tsx:98-105` 등은 시안 HTML 구조(`.media`, `section[data-pod]`)에 의존한다. 이 계약이 타입이나 테스트로 보호되지 않아 템플릿을 바꾸면 조용히 깨진다. 템플릿 쪽에 `data-` 속성 목록을 문서화하고 `FrameCrop`의 선택자를 한 파일 상수(`previewDom.ts`)로 모은다.
  - `:154` 로드마다 `win.addEventListener("scroll", ...)`를 추가한다. 창이 새로 만들어지므로 누수는 아니지만, 정리 경로가 없어 `contentObserver`(`:46-47`)와 달리 비대칭이다.
- 목표 분리: `PreviewFrame.tsx`(iframe + 크기 + 스크롤 복원, `onLoad`에서 `FrameHandle`을 콜백으로 전달), `EditorOverlay.tsx`(Dialog 기반), `useFrameMetrics.ts`.

- 작업량(합계): L

### P1-8. 훅 정합성 정리 (`hooks.ts`)

- `useEditDraft`(`hooks.ts:72-98`)
  - `JSON.stringify`를 렌더마다 3번(`:75-77`)한다. 값이 크면(카피 전체, Pod 목록) 입력마다 비용이 든다.
  - 의존성 배열이 `[savedKey]`뿐인데 effect 본문이 `valueKey`, `baseKey`, `notifySaved`를 쓴다(린트가 없어 지나간다). `valueKey`/`baseKey`를 effect에서 읽는 것은 "렌더 시점 값"이라 현재는 맞지만, 규칙 위반으로 남기면 이후 수정에서 깨진다. 이 훅의 상태기계(`saved`/`base`/`value`의 삼자 비교)는 reducer로 명시하는 편이 낫다: `type Draft = {kind:"clean"} | {kind:"dirty", base} | {kind:"outdated", base}`.
  - 반환하는 `reload`가 매 렌더 새 함수다.
- `useLeaveGuard`(`hooks.ts:54-64`): 모듈 전역 `leaveGuards` Set에 ref를 넣고 `confirmLeave`가 훑는다. 라우터의 `useBlocker`로 대체한다(P1-2).
- `useElapsed`(`hooks.ts:39-50`): `useState(() => Date.now())`로 `start`를 초기화한 뒤 `key`가 바뀔 때 다시 설정한다. 서버 시작 시각(`job.started_at`, `types.ts:332`)이 이미 있는데도 클라이언트가 보기 시작한 시각부터 센다. 새로고침하거나 다른 탭에서 시작한 작업을 열면 경과 시간이 0부터 다시 시작해 실제보다 짧게 보인다(`StepPanel.tsx:88`에서 `activeJob?.id`를 키로 사용). `started_at`을 기준으로 계산하면 이 문제가 없다. 서버 시간대가 naive인 점(P2-3)을 함께 고쳐야 한다.
- `useRunPolling`: P1-1에서 대체.
- 렌더 중 ref 대입 패턴(`hooks.ts:9-12,55-56,78-79`, `StepPanel.tsx:81`, `PageEditor.tsx:113,183-184`, `FrameCrop.tsx:82-83`)은 React 19.2의 `useEffectEvent`로 바꾼다(프로젝트가 `react ^19.3.1`이므로 사용 가능).
  ```ts
  const onTick = useEffectEvent(() => { /* 최신 props·state를 읽는다 */ });
  useEffect(() => { const t = setInterval(onTick, 2000); return () => clearInterval(t); }, []);
  ```
- 작업량: M

### P1-9. UI 프리미티브와 Tailwind 정리 (클래스 문자열 산재 해소)

- 근거: 1.1의 `fieldClass` 6중 정의와 버튼 클래스 복붙. 구체적으로 `rounded-lg bg-primary`가 31곳, `rounded-lg border bg-white`가 39곳이다. `StepPanel.tsx:266,277,287`처럼 한 컴포넌트 안에서도 버튼 3개가 거의 같은 긴 문자열을 반복한다. `StepPanel.tsx:705-708`의 `chip()`, `ConfirmDialog.tsx:25-29`의 `TONE`처럼 지역 변형 맵이 이미 파편적으로 생겼다. 또 `disabled:opacity-40`이 버튼마다 개별 지정이다(`opacity-40` 단독 `ZIP 내려받기`는 `disabled` 상태에서 `a`와 다른 모양, `App.tsx:262-293`).
- 개선안: `shared/ui/`에 아래를 만들고 점진 치환한다. 라이브러리는 `tailwind-variants` 또는 `cva` + `clsx`.
  ```
  Button      variant: primary | secondary | ghost | danger,  size: sm | md,  loading, icon
  IconButton  aria-label 필수 타입으로 강제
  Field       <label> + 컨트롤 + hint + error 연결(aria-describedby), id 자동 (useId)
  TextInput / TextArea / Select   fieldClass 대체
  Chip / ToggleChip               aria-pressed 내장 (칩 3곳 통합)
  Alert       role="alert" | "status", tone    (ErrorMessage, 경고 박스 대체)
  Dialog, Toast, Spinner, Card/Section
  ```
  `Field`가 `useId`로 `htmlFor`/`id`를 연결하면 `InputForm`의 `id="field-persona"` 문자열 결합도 줄일 수 있다.
- 작업량: M

### P1-10. 전체 렌더 비용: 폴링 한 번이 앱 전체를 다시 그린다

- 근거: `run`이 `App`의 단일 state이고(`App.tsx:42`) `StepPanel`·`HtmlPreview`·`FeedbackPanel`·`Stepper`가 모두 `run`을 prop으로 받는다. 이미지 생성 중 폴링 응답(`updated_at`이 바뀔 때마다 `notify.current(polled)`, `hooks.ts:18`)이 올 때마다 이들이 전부 다시 렌더링된다. 각 `StepPanel`은 렌더마다 `selectedPodOrder`, `Object.keys(state.slots)`, `laterSteps.some(...)`(`StepPanel.tsx:182-183`)을 다시 계산한다. `OptionCard`는 `React.memo`가 아니고, 카드 안의 `<img>`는 `withBase(...)`로 같은 URL이라 재요청은 없지만 DOM diff 비용은 든다. `FeedbackPanel`은 `updated_at` 변화마다 서버 요청까지 한다(`FeedbackPanel.tsx:43-45`).
- 개선안: P1-1의 쿼리 `select`와 구조적 공유로 변경된 슬롯만 새 참조가 되게 하고, `SlotView`/`OptionCard`를 `memo`로 감싼다. `FeedbackPanel`은 "다시 생성/수정 요청이 피드백을 쌓는다"는 사실만 필요하므로 `run.job` 전이 시점에 `invalidateQueries(["feedback", runId])`를 호출하게 한다. 먼저 React DevTools Profiler로 이미지 생성 중 폴링 한 틱의 렌더 개수를 측정해 기준선을 남긴다(측정 없이 `memo`를 흩뿌리지 않는다).
- 작업량: S~M

### P1-11. 전역 `ErrorBoundary`와 비정상 데이터 방어

- 근거: `ErrorBoundary` 없음(`grep` 결과 없음). `main.tsx:6-10`은 `StrictMode > App`만 렌더한다. 렌더 중 예외 하나(예: 서버가 예상 밖 `content`를 주었을 때 `OptionCard.tsx:19-35`의 `(original as CopyContent).pods.find` 접근)로 전체가 빈 화면이 된다. 이미 서버 데이터를 `as`로 캐스팅하는 곳이 `OptionCard`, `StepPanel`(`:653,662,670`), `InputForm.readDraft`(`:55`)에 있다.
- 개선안: 라우트 단위 `ErrorBoundary`(React Router의 `errorElement` 또는 `react-error-boundary`)와 "새로고침/목록으로" 동작. 외부에서 들어오는 JSON 중 `localStorage` 임시 저장은 `zod`로 파싱하고 실패하면 폐기한다. 서버 응답은 생성 타입을 신뢰하되, 서버 변경에 취약한 경계(`run.steps` 전체)는 개발 모드에서만 `zod`로 한 번 검증하는 `assertRun`을 둔다.
- 작업량: S

---

### P2 (다듬기)

- **P2-1 `key={index}` 11곳**: 카드·옵션 목록에서 인덱스 키를 쓴다(예: `StepPanel.tsx:601,342`, `PageEditor.tsx:487`). 순서가 바뀌지 않는 목록이라 현재는 무해하지만, `kept_edits`(`StepPanel.tsx:599`)처럼 "인덱스에 붙은 상태"가 있어 안 바뀐다는 가정이 깨지면 상태가 엇갈린다. 안정 id가 없는 곳은 서버 `Option`에 `id`를 부여한다.
- **P2-2 배열 이동 함수 중복**: 동일한 `move(items, from, to)`가 `PageEditor.tsx:52`와 `PodEditBox.tsx:16`에 복제되어 있고, `PodsField.tsx:22`에도 비슷한 이동 로직이 있다. `shared/lib/array.ts`로 모은다.
- **P2-3 시간대**: 백엔드가 naive `datetime.now()`(`store.py:122`, `db.py:50`)를 쓰고, 프론트가 `new Date(iso).toLocaleString(...)`(`RunList.tsx:21`)로 표시한다. 서버와 브라우저의 시간대가 다르면 시각이 어긋난다. 서버를 UTC aware로 바꾸고(`datetime.now(timezone.utc)`) 프론트는 그대로 두면 정상 표시된다.
- **P2-4 `window.confirm` 폴백**: `ConfirmDialog.tsx:14`는 `ConfirmHost`가 마운트되기 전에 `ask`가 호출되면 `window.confirm`을 쓴다. 정상 앱에서는 도달하지 않지만 테스트에서 혼란을 준다. 큐 도입(P0-2) 후 폴백을 없애고 호스트 마운트 전에는 큐에만 쌓는다.
- **P2-5 `hash` 선택자 예외**: `App.tsx:87`의 `document.querySelector(window.location.hash)`는 해시가 유효한 선택자가 아니면 `SyntaxError`를 던진다(`requestAnimationFrame` 콜백이라 앱이 죽지는 않지만 스크롤이 조용히 사라진다). `document.getElementById(hash.slice(1))`로 바꾼다. 라우터 도입 시 해시 스크롤은 `useEffect` 한 곳에서 처리한다.
- **P2-6 `Glossary`/`FeedbackPanel` 팝오버**: 포커스 관리와 `aria-expanded`/`aria-controls`가 부분적이다(`FeedbackPanel.tsx:88`에는 `aria-expanded`가 있고 `Glossary`는 확인되지 않음). `popover` 속성(네이티브) 또는 `Dialog` 프리미티브의 비모달 변형으로 정리한다.
- **P2-7 `StepPanel.tsx:247-249` 잠금 표시**: 잠긴 단계는 `opacity-50`만 주고 내부는 `!locked &&` 조건으로 렌더를 막는다(`:348`). 헤더 버튼은 `disabled`이지만 섹션에 `aria-disabled`가 없다. `HtmlPreview.tsx:215`도 `opacity-50`만이다.
- **P2-8 폰트 CDN**: `index.html`이 jsDelivr 폰트 CSS를 외부 로드한다(SRI 없음, 사내망 배포 시 차단 가능). `@fontsource-variable/pretendard`로 번들에 포함하는 것을 검토한다.
- **P2-9 `tsconfig`**: `strict`와 `noUnused*`는 켜져 있다. `noUncheckedIndexedAccess`를 켜면 `StepPanel.tsx:599`, `PageEditor.tsx:372`(`currentItems[i - 1].layout`) 같은 인덱스 접근이 타입에서 잡힌다. 한 번에 켜면 오류가 많을 수 있어 `// @ts-expect-error` 없이 점진 적용하거나 파일 단위로 맞춘다. `verbatimModuleSyntax`도 권장.
- **P2-10 에러 문자열 `\n` 규약**: `ErrorMessage.tsx:1-4`의 요약/상세 분리는 `ApiError`(P1-5) 도입 후 `message`/`detail` 필드로 대체한다.
- **P2-11 `ZIP 내려받기` 비활성 표현**: `App.tsx:278-293`은 `html`이 없을 때 별도 `button disabled`, 있을 때 `a download`로 분기해 두 요소의 스타일이 중복된다. `Button`의 `asChild`/`as="a"` 변형으로 합친다.

---

## 3. 목표 프론트 아키텍처와 단계별 마이그레이션

### 3.1 목표 구조

```
frontend/src/
  app/
    main.tsx            QueryClientProvider, RouterProvider, ErrorBoundary, Toaster, ConfirmHost
    router.tsx          경로 정의 + loader(인증 확인)
    layout/AppShell.tsx 헤더, 연결 배너 (onlineManager 구독)
  routes/
    LoginPage.tsx
    RunsPage.tsx         (구 RunList)
    NewRunPage.tsx       (구 InputForm 래퍼)
    RunPage.tsx          (구 App의 실행 화면 부분)
    TemplatesPage.tsx
    FeedbackPage.tsx
  features/
    run/
      queries.ts, mutations.ts, model.ts(isStepComplete 등), jobQueue.ts
      step/…             (P1-3 구조)
      preview/…          PreviewFrame, EditorOverlay
    input/
      InputForm.tsx, useInputDraft.ts, sections/…, color/…, photos/…, profile/…
    page-editor/…        (P1-7 구조)
    templates/…
    feedback/…
  shared/
    api/ client.ts(ApiError, request, timeout, signal), schema.d.ts(생성), meta.ts
    ui/  Button, Field, Chip, Alert, Dialog, Toast, Spinner, Card
    lib/ array.ts, format.ts, hex.ts
  styles/ index.css (@theme 토큰만 유지)
```

원칙
1. 서버 상태 = TanStack Query, 화면 상태 = 컴포넌트 `useState`/`useReducer`, URL이 가질 수 있는 것은 URL. 새 전역 상태 라이브러리는 도입하지 않는다(`zustand` 불필요: 대기열은 run 단위 provider와 reducer로 충분).
2. 네트워크 호출은 `features/*/queries.ts`와 `mutations.ts`에서만 한다. 컴포넌트는 `api.`를 직접 부르지 않는다(현재 54곳).
3. 컴포넌트 하나는 150줄 안쪽, 훅·순수 함수는 별도 파일로 분리해 단위 테스트가 가능하게 한다.
4. 오버레이는 `Dialog` 하나, 버튼·입력은 `shared/ui`만 사용한다(린트로 강제: `no-restricted-syntax`로 `<button className="…bg-primary…">` 직접 사용 금지, 점진 적용).

### 3.2 마이그레이션 순서

각 단계는 독립적으로 머지 가능하고, 단계마다 동작이 바뀌지 않는 것을 확인한 뒤 넘어간다.

| 단계 | 내용 | 해소하는 문제 | 작업량 |
|---|---|---|---|
| 0 | 툴링(4장): Biome/ESLint, Vitest, CI. 규칙은 먼저 `warn`으로 켜서 기존 위반 목록을 만든다 | 린트 주석만 있고 린터가 없음 | S |
| 1 | 순수 로직 추출 + 테스트: `colors.ts`, `editDiff.ts`, `model.ts`(isStepComplete 등), `profileDiff.ts`, `jobQueue.ts`(reducer) | P1-3·P1-7 기반, 회귀 안전망 | M |
| 2 | `api` 계층: `ApiError`, `signal`/timeout, 응답 검증, 업로드 분리. 호출 시그니처는 호환 유지 | P1-5, P0-3의 기반 | M |
| 3 | `shared/ui`: `Dialog`(+`ConfirmHost` 큐), `Button`, `Field`, `Chip`, `Alert`. 기존 컴포넌트는 새 프리미티브를 쓰도록 하나씩 치환 | P0-2, P1-6, P1-9 | M |
| 4 | OpenAPI 타입 생성. 백엔드에서 `Option` 단계별 모델화와 `revised_from`, `GET /api/meta`를 먼저 머지 | P1-4 | M~L |
| 5 | Router + QueryClient 도입. 먼저 읽기 중심 화면(`RunsPage`, `FeedbackPage`, `TemplatesPage`)을 쿼리로 이전 | P0-3(일부), P1-1, P1-2 | M |
| 6 | 실행 화면 이전: `useRun`(job 기반 `refetchInterval`), `waitForJob`/`useRunPolling` 삭제, `RunJobsProvider` | P0-1(2안), P1-1 | L |
| 7 | `StepPanel` 해체(P1-3), `HtmlPreview`/`PageEditor`/`ColorLineupField`/`InputForm` 분해(P1-7), 훅 정리(P1-8) | P1-3·7·8, P1-10 | L |
| 8 | 서버 측 "남은 Pod 전부 생성" 작업으로 이전(백엔드 변경)하고 클라이언트 `generateEachPod` 루프를 제거 | P0-1(근본) | M |
| 9 | 접근성 패스(`jsx-a11y` 경고 0, `aria-pressed`/이름 없는 버튼 정리), `ErrorBoundary`, 임시 저장 zod 검증, P2 일괄 | P1-11, P2 | M |

순서의 이유: 0~3은 위험이 낮고 이후 모든 단계의 안전망이 된다. 4는 5·6의 타입을 확정한다. 5에서 읽기 화면을 먼저 옮겨 쿼리 패턴을 검증하고, 가장 복잡한 6(작업 폴링)은 그다음에 한다. 7의 분해는 새 기반(쿼리, 프리미티브, 생성 타입) 위에서 해야 이중 작업이 없다.

---

## 4. 테스트·툴링 도입 계획

### 4.1 정적 검사

- Biome(`@biomejs/biome`)을 포맷+기본 린트로 도입한다. `a11y` 규칙군과 `useExhaustiveDependencies`를 켠다. React 19의 렌더 중 ref 접근 같은 규칙이 필요하면 `eslint-plugin-react-hooks`(v6의 `recommended-latest`)와 `eslint-plugin-jsx-a11y`를 ESLint 플랫 설정으로 같이 쓴다. 둘을 같이 쓸 경우 Biome은 포맷만 맡고 린트는 ESLint 하나로 일원화해 중복 경고를 피한다.
- `package.json` 스크립트
  ```jsonc
  "typecheck": "tsc --noEmit",
  "lint": "eslint . && biome format .",
  "test": "vitest run",
  "test:watch": "vitest",
  "check": "pnpm typecheck && pnpm lint && pnpm test",
  "build": "vite build"          // typecheck는 check로 분리, CI에서 둘 다 실행
  ```
- 규칙 도입은 두 단계로 한다. 먼저 `warn`으로 켜서 현재 위반 수를 기록(예: `react-hooks/exhaustive-deps` 3건, `refs` 위반 6곳 내외, `jsx-a11y` 목록)하고, 0이 되면 `error`로 올린다.

### 4.2 테스트 스택

- Vitest + `@testing-library/react` + `@testing-library/user-event` + `jsdom` + MSW(네트워크 목킹). `vitest.config.ts`는 `vite.config.ts`와 `environment: "jsdom"`, `setupFiles`를 공유한다.
- 선행 조건: 모듈 로드 시 `window`를 읽는 코드(`ColorLineupField.tsx:106` `EyeDropper`)는 지연 평가로 바꾼다.

### 4.3 테스트 우선순위 (비용 대비 효과 순)

| 우선 | 대상 | 방식 | 이유 |
|---|---|---|---|
| 1 | `isStepComplete`, `selectedOption`, `selectedPodOrder`, `diffProfiles`/`flattenProfile`(`profileDiff.ts`) | 단위 | 순수 함수, 이미 코드가 분리되어 있음 |
| 2 | `colors.ts`(`parse/serialize/normalizeHex/guessName/dominantColors`) | 단위(속성 기반 `fast-check`로 `serialize(parse(x))` 왕복) | 문자열 직렬화 규약이 취약 |
| 3 | `request`/`ApiError`/`friendlyError` | MSW로 401·409·422·502·비JSON 200 | P1-5의 회귀 방지 |
| 4 | `jobQueue` reducer | 단위 | "중지 시 대기열 비움", "생성 중 수정 요청 대기" |
| 5 | `useRun` 폴링 | fake timers + MSW: job이 있을 때만 2초 간격, 사라지면 중단, 언마운트 시 중단 | P0-1 회귀 방지 |
| 6 | `ConfirmHost` | RTL: 요청 두 개 연속 시 둘 다 resolve, Esc는 null, 포커스 복귀 | P0-2 회귀 방지 |
| 7 | `useEditDraft`(또는 대체 reducer) | 단위 | outdated/changed 전이 |
| 8 | `InputForm` 검증과 임시 저장 | RTL: 빈 폼 제출 시 `missing` 안내와 첫 필드 포커스, 손상된 `localStorage` 값 폐기 | 임시 저장 JSON 검증 |
| 9 | `editDiff`/`usePageEditDraft` | 단위: 변경된 항목만 `PageEdit`에 포함, undo 그룹핑(`GROUP_MS`) | `PageEditor`의 핵심 로직 |
| 10 | E2E 스모크(Playwright) | 로그인 → 입력 → ① 생성(백엔드는 모킹 서버 또는 `LLM_MOCK` 설정이 있으면 사용) → 선택 → 새로고침 후 복원 | 라우팅·폴링 통합 확인 |

### 4.4 계약 테스트

- `pnpm check:api`(OpenAPI 생성 결과와 커밋된 `schema.d.ts` 비교)를 CI에 넣는다.
- 백엔드 상수와 프론트 상수의 일치는 `GET /api/meta` 도입 후에는 타입으로 해결된다. 그 전까지는 `tests/contract.test.ts`에서 백엔드 `domain.py`의 `MAX_PODS` 등을 읽어 비교하는 간단한 스크립트로 막는다.

### 4.5 CI

`.github/workflows/frontend.yml`에 `pnpm install --frozen-lockfile` → `typecheck` → `lint` → `test` → `build`를 PR마다 실행한다. 현재 `.github/`에는 템플릿만 있어 PR 병합 전 어떤 검사도 자동으로 돌지 않는다. 최소 구성이라도 먼저 넣는 것이 0단계의 핵심이다.

### 4.6 도입 시 예상 작업량

| 항목 | 작업량 |
|---|---|
| Biome/ESLint 설정 + 기존 위반 목록화 | S |
| Vitest + RTL + MSW 세팅, 순수 함수 테스트 1~4번 | S~M |
| 훅/컴포넌트 테스트 5~9번 | M |
| Playwright 스모크 | M |
| CI 워크플로 | S |

---

## 부록. 이 문서가 확인한 사실 중 후속 검증이 필요한 항목

- P0-1은 코드 경로를 근거로 한 분석이다. 재현은 "이미지 단계에서 전체 생성 → 첫 Pod 응답 전 '내 작업' 클릭 → '이동하기'" 순서로 확인할 수 있다(실제 실행은 하지 않았다).
- P0-2의 Tab/단축키 충돌은 두 `keydown` 리스너(`ConfirmDialog.tsx:57-63`, `HtmlPreview.tsx:109-126`)의 코드 읽기 결과다. 브라우저에서 편집 화면 → "수정 닫기"(수정이 있는 상태) → Tab으로 확인해야 한다.
- P1-7의 iframe `sandbox` 적용 가능 여부는 템플릿(`crm.html.j2`)에 스크립트가 필요한지에 달려 있다. 이 문서 작성 중에는 템플릿 파일을 읽지 않았다.
- OpenAPI 생성(P1-4)은 `backend/app/core/state.py`의 `Option.content: dict[str, Any]` 때문에 지금 상태로는 단계별 content 타입이 나오지 않는다는 점만 코드로 확인했고, 실제 `/openapi.json` 출력은 확인하지 않았다.
