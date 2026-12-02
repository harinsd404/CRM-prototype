# 백엔드 아키텍처 개선안

> 범위: `backend/app/**`, `backend/scripts/**` 전체를 읽고 쓴 진단이다. 코드는 고치지 않았다.
> 근거는 모두 `경로:줄` 형식이며 2026-12-02 `main`(39e7128) 기준이다.

## 1. 한 줄 요약과 현재 구조 진단

**한 줄 요약**: 도메인 규칙(검사·정규화·프롬프트 조립)은 꼼꼼하지만, 그것을 감싸는 "작업 실행·상태 저장·동시성" 층이 `api/runs.py` 한 파일과 모듈 전역 변수에 흩어져 있다. 그래서 **생성 중에 앞 단계를 바꾸면 결과가 어긋나고**, **실패해도 다시 시도해 봐야 소용없는 오류까지 재시도하며**, **테스트를 붙일 지점이 없다**. 뜯어고칠 곳은 도메인 규칙이 아니라 이 실행 층이다.

### 1-1. 현재 구조

```
HTTP ─► api/runs.py (782줄) ───────────────────────────────────────────────┐
         │ 요청 DTO, 권한 확인, 단계 전이 규칙(_apply_change·_follow_pod_order),│
         │ 백그라운드 작업 러너(_start_job·_running·_stopped),                  │
         │ 이미지 작업 백업/복원, 페이지 수정, 템플릿 저장, ZIP 내보내기        │
         ▼                                                                    │
   core/store.mutate_run ── 전역 threading.RLock ── SQLite runs.state(JSON 120KB)
   core/guard  ── 모듈 전역 set/deque (실행 잠금·분당 횟수) + data/usage.json
         │
   steps/base.Step ── collect_options / with_retry / invoke_structured(세마포어)
   steps/{pod,copy,image}.py ── 규칙 검사 + LLM 호출
   steps/{profile,improve,product_page}.py, image.check_product ── LLM을 각자 직접 호출
   providers/image.py ── Vertex 이미지(자체 429 재시도·대체 모델) / pool / placeholder
         │
   data/runs/{id}/ images·product·html_input.json   (파일)
   data/app.db  users·sessions·templates·profile_versions·feedback·runs(JSON)
```

### 1-2. 진단 요약

| 영역 | 상태 | 핵심 문제 |
|---|---|---|
| 도메인 규칙 | 좋음 | `check_copy`·`missing_conditions`·`normalize_brief` 등이 순수 함수라 테스트하기 쉽다. 다만 테스트가 하나도 없다 |
| 실행 층 | 약함 | 작업 러너·전이 규칙·HTTP 예외가 `api/runs.py`에 뒤섞임. 진실의 원천이 셋(DB의 `run.job`, `guard._busy_runs`, `runs._running`) |
| 상태 모델 | 보통 | `Option.content: dict[str, Any]`라 단계별 스키마가 저장 순간 사라진다. 상태 하나가 120KB이고 2초마다 통째로 오간다 |
| LLM 추상화 | 약함 | 호출 경로 5개가 타임아웃·재시도·동시성 제한을 제각각 둔다. mock 분기 8곳 |
| 비동기 | 보통 | async 핸들러·미들웨어·작업 콜백 안에서 동기 SQLite·PIL·파일 I/O |
| 테스트 | 없음 | import만 해도 DB 생성·시드·작업 정리가 돈다(`main.py:13-16`) |

---

## 2. 발견한 문제 목록

우선순위: **P0** 버그·위험 / **P1** 완성도를 크게 올림 / **P2** 다듬기. 작업량: S(반나절 이하) / M(1~2일) / L(3일 이상).

### P0-1. 생성이 도는 동안 앞 단계를 다시 고르면, 옛 전제로 만든 결과가 새 선택 위에 저장된다

- **근거**
  - `select_option`은 돌고 있는 작업을 확인하지 않는다: `backend/app/api/runs.py:442-468`. 확인하는 곳은 `save_page_edit`뿐이다: `backend/app/api/runs.py:748-749`.
  - 카피 생성 작업은 요청 시점의 `run`을 붙잡고 생성한 뒤(`runs.py:212`, `runs.py:234`), 저장할 때 최신 상태에 결과를 그대로 넣는다(`runs.py:239-247`).
  - 이미지 작업도 같다. 생성 중인 슬롯은 `options`가 비어 있어서, 그 사이 ①을 바꿔 레이아웃이 달라져도 `_apply_change`가 화면비 불일치를 표시하지 못한다(`runs.py:572-574`: `option`이 `None`이면 검사 생략). 그 뒤 옛 레이아웃의 화면비로 그린 이미지가 `on_option`으로 붙는다(`runs.py:397-408`).
- **왜 문제인가**: ② 카피를 만드는 40초 동안 다른 탭이나 같은 화면에서 ①의 다른 안을 고르면, ②는 옛 Pod 순서·레이아웃으로 쓴 카피가 되고 경고도 옛 계획 기준이다. ③도 레이아웃과 맞지 않는 화면비의 이미지가 `stale` 표시 없이 남고, ④에서 그대로 조립된다. 문서(`docs/flow.md` 4절)가 약속한 "앞 단계 변경은 뒤 단계에 반영하거나 표시한다"가 생성 중에는 지켜지지 않는다.
- **개선안**: 둘 중 하나를 고르되, 둘 다 하는 편이 안전하다.
  1. **막기**: 작업이 돌고 있으면 그 작업 단계보다 앞 단계의 선택·수정·페이지 수정을 409로 거절한다. 판단은 메모리 집합이 아니라 DB의 `run.job`으로 한다.
  2. **지문 대조**: 작업을 시작할 때 전제(앞 단계에서 고른 안)의 지문을 `Job`에 남기고, 결과를 저장할 때 다시 계산해 다르면 저장하지 않거나 `stale`로 표시한다.

  ```python
  # domain/transitions.py
  def basis(run: RunState, step: str) -> str:
      """step 생성이 전제로 하는 앞 단계 선택 결과의 지문."""
      upstream = STEP_ORDER[: STEP_ORDER.index(step)]
      payload = {s: run.selected(s) for s in upstream if s != "image"}
      return hashlib.sha1(json.dumps(payload, sort_keys=True, ensure_ascii=False).encode()).hexdigest()[:12]

  def ensure_not_upstream_of_job(run: RunState, step: str) -> None:
      job = run.job
      if job and job.error is None and STEP_ORDER.index(step) < STEP_ORDER.index(job.step):
          raise Conflict(f"'{job.step}' 생성 중에는 '{step}' 선택을 바꿀 수 없습니다.")

  # 작업 결과 저장 시
  def apply(fresh: RunState) -> None:
      if basis(fresh, step_name) != job.basis:
          raise Conflict("생성하는 사이 앞 단계가 바뀌었습니다. 다시 생성해 주세요.")
  ```
- **작업량**: S (막기) / M (지문 대조 + 이미지 단계의 부분 결과 처리)

### P0-2. 이미지 여러 Pod를 한 번에 생성하면 한 Pod 실패 뒤에도 나머지가 계속 돌며 복원된 상태를 고친다

- **근거**
  - `Step.generate`가 `asyncio.gather`를 `return_exceptions` 없이 쓴다: `backend/app/steps/base.py:146-150`. 이렇게 쓰면 한 코루틴이 예외를 내도 **나머지는 취소되지 않고 계속 돈다**.
  - 실패하면 `_start_image_job`의 `work`가 원래 안으로 복원하고(`runs.py:417-426`) 작업이 끝나 실행 잠금이 풀린다(`runs.py:331-334`).
  - 살아남은 Pod의 코루틴은 계속 `on_option`을 부르고, `on_option`은 복원된 옛 `SlotState`에 새 안을 덧붙이고 `pending`을 깎는다(`runs.py:398-406`). 잠금은 이미 풀렸으므로 사용자가 새 생성을 시작하면 두 작업이 한 실행에 겹친다. 이미지 비용도 계속 든다.
- **도달 가능성**: 현재 화면은 Pod를 하나씩 요청한다(`frontend/src/components/StepPanel.tsx:207-211`). 하지만 API는 `slot` 없이 이미지 단계를 부르는 경로를 열어 두었다(`runs.py:222`, `runs.py:229-230`). 이 경로를 쓰는 순간 위 문제가 생긴다. 또 이 경로에서는 Pod들이 병렬로 연출안을 쓰므로 `_other_pods`(`steps/image.py:370-386`)의 "다른 Pod와 겹치지 않게"도 동작하지 않는다.
- **개선안**: 이 경로를 없애거나, `asyncio.TaskGroup`(Python 3.11+)으로 바꿔 하나가 실패하면 형제를 취소한다. 서버에서 Pod를 차례로 돌리는 편이 `_other_pods`의 의도와도 맞다(P1-4 참고).

  ```python
  async def generate(self, run, slots, feedback=None, on_option=None) -> dict[str, SlotState]:
      results: dict[str, SlotState] = {}
      async with asyncio.TaskGroup() as tg:          # 하나가 실패하면 나머지를 취소한다
          tasks = {s: tg.create_task(self.generate_slot(run, s, feedback, on_option)) for s in slots}
      return {s: t.result() for s, t in tasks.items()}
  ```
- **작업량**: S

### P0-3. 로그인 없이 공식 제품 사진·폰트가 공개되고, 로그인한 사용자는 남의 실행 파일을 볼 수 있다

- **근거**
  - 로그인 검사 대상은 `/api/files/`와 `/api/uploads/`뿐이다: `backend/app/main.py:36`, `main.py:44`.
  - `/api/assets`는 `assets/` 폴더 전체를 인증 없이 내보낸다: `backend/app/main.py:74`. 여기에는 `assets/product/*.png`(사내 공유용 공식 사진)와 `assets/fonts/SamsungOneArabic-*.ttf`가 있고, 배포 주소는 Cloudflare 뒤의 공개 도메인이다(`docs/flow.md` 2절).
  - `/api/files`는 `data/runs` 전체를 마운트하고 **소유자 검사를 하지 않는다**(`main.py:70`). 실행 id는 `날짜-시각-hex6`이라(`store.py:98`) 추측 범위가 좁다. 예전 실행 폴더에 남은 `state.json`도 이 경로로 읽힌다.
- **왜 문제인가**: 폰트 라이선스와 사내 자료 유출 위험이다. API 라우트는 모두 `_get_run(run_id, user)`로 소유자를 확인하는데(`runs.py:52-57`), 파일 경로만 그 규칙에서 빠져 있다.
- **개선안**: `/api/assets`도 로그인 검사 대상에 넣는다. 다만 ZIP으로 내려받은 시안은 상대 경로로 바꾸므로(`runs.py:766`) 영향이 없다. `/api/files/{run_id}/...`는 정적 마운트 대신 라우트로 바꿔 소유자를 확인한다. 이렇게 하면 미들웨어의 쿠키 직접 파싱(`main.py:45-51`)도 없앨 수 있다.

  ```python
  @router.get("/files/{run_id}/images/{name}")
  async def run_image(run_id: str, name: str, user: CurrentUser) -> FileResponse:
      await runs.ensure_owner(run_id, user.id)          # 404
      path = files.image_path(run_id, name)              # 이름 검증 + images/ 밖 차단
      return FileResponse(path, headers={"Cache-Control": "private, max-age=86400, immutable"})
  ```
- **작업량**: S

### P0-4. 다시 해도 안 되는 오류까지 재시도해 시간·비용을 버리고, 실패 원인을 문자열로 추측한다

- **근거**
  - `with_retry`는 모든 `Exception`을 3번까지 다시 시도하고 5초·10초 기다린다: `backend/app/steps/base.py:133-144`.
  - 그래서 참조 사진이 없을 때의 `RuntimeError`(`backend/app/providers/image.py:265-271`)도 3번 시도하고 15초를 기다린 뒤 실패한다. 권한 오류(403), 잘못된 인자(400), 안전 필터 차단(`image.py:286-288`)도 같다.
  - 이미지 한 장의 최대 호출 수는 `with_retry` 3번 × (기본 모델 3번 + 대체 모델 3번)(`providers/image.py:211-234`, `image.py:240-261`) = **18번**이고, 한 번에 최대 120초다(`config.py:36`).
  - 텍스트는 LangChain 내부 재시도(`backend/app/llm.py:22`, `max_retries=2`)를 `with_retry`가 다시 감싼다.
  - 실패 이유는 메시지 문자열에 "429"가 있는지로 고른다: `backend/app/steps/base.py:28`.
- **왜 문제인가**: 사진이 빠진 상태를 고른 연출안은 성공할 수 없는데도 사용자는 15초 넘게 기다린다. 429가 계속되면 Pod 하나에 수십 분까지 걸릴 수 있지만, 작업 전체에 시간 제한이 없다(아래 P1-6).
- **개선안**: 오류를 **재시도 가능 / 불가능 / 사용자 조치 필요**로 나누는 예외 계층을 두고, 재시도 정책을 한 곳(LLM·이미지 클라이언트)에만 둔다.

  ```python
  # llm/errors.py
  class GenerationError(Exception):
      retryable: bool = False
      user_message: str = "모델이 안을 만들지 못했습니다."

  class RateLimited(GenerationError):   retryable = True;  user_message = "모델 사용량 초과(429) — 잠시 뒤 다시 생성"
  class ModelTimeout(GenerationError):  retryable = True;  user_message = "응답 시간 초과"
  class BadOutput(GenerationError):     retryable = True    # 스키마 위반·중복 안·검사 실패
  class Blocked(GenerationError):       retryable = False;  user_message = "안전 필터에 걸렸습니다. 연출을 바꿔 주세요."
  class MissingReference(GenerationError): retryable = False

  def classify(e: BaseException) -> GenerationError:
      # google.genai.errors.ClientError(code=429) → RateLimited, ServerError → retryable,
      # asyncio.TimeoutError → ModelTimeout, pydantic.ValidationError → BadOutput ...
      ...
  ```
  `with_retry`는 `e.retryable`일 때만 다시 시도하고, `failure_reason`은 `e.user_message`를 그대로 쓴다. LangChain 내부 재시도는 `max_retries=0`으로 끄고 한 층에서만 다시 시도한다.
- **작업량**: M

### P1-1. `api/runs.py`(782줄)를 HTTP·유스케이스·도메인 전이·작업 러너로 나눈다

- **근거**: `backend/app/api/runs.py` 한 파일에 다음이 함께 있다.

  | 줄 | 내용 | 가야 할 곳 |
  |---|---|---|
  | 35-50, 74-89, 112-115, 135-138, 657-668 | 요청·응답 DTO | `api/schemas.py` |
  | 140-186 | 실행을 템플릿으로 저장(버전 충돌 판단) | `services/templates.py` |
  | 252-348 | 백그라운드 작업 러너, `_jobs`·`_running`·`_stopped` 전역 | `services/jobs.py` (`JobManager`) |
  | 382-439 | 이미지 작업 백업·복원 | `services/jobs.py` + `services/generation.py` |
  | 548-604 | `_snapshot`·`_apply_change`·`_follow_pod_order` (단계 전이 규칙) | `domain/transitions.py` (순수 함수) |
  | 607-613, 643-646, 756-782 | 조립·배포 경로 붙이기·ZIP | `services/export.py` |
  | 671-728 | 페이지 수정 적용 | `services/page_edit.py` |

- **왜 문제인가**
  - 도메인 전이 함수가 `HTTPException`을 직접 던진다(`runs.py:675`, `runs.py:700`, `runs.py:728`). 그래서 HTTP 없이 테스트하거나 다른 곳(스크립트, 작업 러너)에서 다시 쓸 수 없다.
  - 작업 러너는 `HTTPException`을 잡아 `detail`을 오류로 저장하는(`runs.py:315-316`) 식으로 HTTP 개념이 백그라운드까지 새어 들어간다.
  - `_apply_change`는 `api` 계층에 있으면서 `STEPS["copy"].postprocess`를 부른다(`runs.py:599-603`). 계층 방향이 거꾸로다.
- **개선안**: 도메인 예외(`NotFound`, `Conflict`, `Precondition`, `InvalidEdit`)를 두고, `main.py`에서 예외 처리기 하나로 HTTP 상태 코드에 대응시킨다. 라우터는 "권한 확인 → 서비스 호출 → 응답 변환"만 한다(목표 구조는 3장).
- **작업량**: L (단계적으로 가능. 순서는 3-2절)

### P1-2. 상태 저장의 진실의 원천을 하나로 합친다 (DB `run.job` · `guard._busy_runs` · `runs._running`)

- **근거**
  - "이 실행에서 작업이 돈다"는 사실이 세 곳에 있다. DB의 `RunState.job`(`backend/app/core/state.py:240`), 메모리 집합 `guard._busy_runs`(`backend/app/core/guard.py:18`, `guard.py:22-27`), 메모리 딕셔너리 `runs._running`(`backend/app/api/runs.py:257`).
  - 서버를 재시작하면 메모리 두 곳은 비고 DB는 남아서, 시작할 때 `clear_unfinished_jobs`로 맞춘다(`backend/app/core/store.py:153-169`, `main.py:16`). 이 함수는 저장된 JSON 문자열에 `'"job":{'`가 있는지로 대상을 찾는다(`store.py:157`). 직렬화 방식이 바뀌면 깨진다.
  - `undo_job`은 동기 핸들러(스레드 풀)에서 `guard.run_lock`을 쓴다(`runs.py:364`). 이벤트 루프의 `lock_run`(`runs.py:272`)과 같은 `set`을 확인한 뒤 추가하는데, 이 둘이 원자적이지 않다(`guard.py:25-27`).
  - `mutate_run`은 **모든 실행이 함께 쓰는 전역 RLock** 하나로 읽기-고치기-쓰기를 직렬화한다(`store.py:135`, `store.py:141`).
- **왜 문제인가**: 지금은 uvicorn 워커 1개(`infra/deploy.sh:48`)라 대체로 맞지만, 판단 근거가 셋이라 어긋날 수 있다. P0-1의 "작업 중이면 앞 단계 선택 거절"도 어느 것을 볼지 애매해진다. 워커를 늘리는 순간 잠금·분당 횟수·작업 취소가 모두 깨진다.
- **개선안**
  - 잠금은 `run.job` 하나로 한다. "job이 비었거나 오류일 때만 새 job을 넣는다"를 `mutate_run` 안에서 검사하면 그 자체로 원자적이다.
  - 동시 쓰기는 전역 RLock 대신 **실행별 낙관적 잠금**으로 바꾼다. `runs`에 `version` 칸을 두고 `UPDATE … WHERE id=? AND version=?`가 0행이면 다시 읽어 다시 적용한다. 다중 워커에서도 맞고, 다른 실행끼리는 서로 기다리지 않는다.

  ```python
  async def mutate(self, run_id: str, change: Callable[[RunState], T]) -> tuple[RunState, T]:
      for _ in range(5):
          row = await self._get(run_id)                       # (state_json, version)
          run = RunState.model_validate_json(row.state)
          result = change(run)                                 # 도메인 예외는 그대로 위로
          if await self._cas(run_id, run, expected=row.version):
              return run, result
      raise Conflict("동시에 고치는 요청이 많습니다. 다시 시도해 주세요.")
  ```
  - `_running`(취소용 Task 참조)은 메모리에 남아야 하지만 `JobManager` 안에 숨기고, 취소 가능 여부는 DB의 `job.id`와 대조해 판단한다(지금 `runs.py:373`에서 하는 방식을 공식화).
- **작업량**: M

### P1-3. `Option.content`를 단계별 타입으로 바꾼다

- **근거**: 단계마다 Pydantic 스키마(`PodOption`, `CopyOption`, `ImageOption`)가 있지만, 저장하는 순간 `content: dict[str, Any]`가 된다(`backend/app/core/state.py:154-157`, 변환은 `steps/base.py:152-154`). 그 뒤로는 문자열 키로 접근한다: `runs.py:553`(`["pods"]`, `["headline"]`), `runs.py:567`, `runs.py:575-579`(`["brief"]["ratio"]`), `core/render.py:14-30`, `core/feedback.py:48-59`, `steps/image.py:334-341`, `steps/image.py:379`. 다시 모델로 만들 때는 `CopyOption.model_validate(option.content)`처럼 매번 검증한다(`runs.py:522`, `runs.py:602`).
- **왜 문제인가**: 키 오타나 스키마 변경이 정적 검사에 걸리지 않고, 실행 중 `KeyError`가 된다. `feedback.build_context`는 이것을 `except (AssertionError, KeyError, StopIteration)`로 덮는다(`core/feedback.py:60`).
- **개선안**: `RunState.steps`를 딕셔너리에서 **이름이 정해진 필드**로 바꾸고 제네릭으로 내용 타입을 묶는다. JSON 모양(`"steps": {"pod": …, "copy": …, "image": …}`)이 그대로라 **저장된 데이터를 옮길 필요가 없다**.

  ```python
  C = TypeVar("C", bound=BaseModel)

  class Option(BaseModel, Generic[C]):
      angle: str
      content: C
      warnings: list[str] = []

  class SlotState(BaseModel, Generic[C]):
      options: list[Option[C]] = []
      selected: int | None = None
      edited: Option[C] | None = None
      ...

  class Steps(BaseModel):
      pod: StepState[PodOption] = StepState()
      copy_: StepState[CopyOption] = Field(StepState(), alias="copy")
      image: StepState[ImageOption] = StepState()

  # 사용처
  plan = run.steps.pod.selected().content.items          # list[PodPlanItem]
  ratio = slot.selected_option.content.brief.ratio
  ```
  - 이를 위해 `PodOption`·`CopyOption`·`ImageOption`을 `steps/`에서 `domain/`으로 옮겨 순환 import를 끊는다(지금 `core/state.py`는 `steps`를 import하지 못해서 dict로 둔 것으로 보인다).
  - 예전 실행 호환(`ImageBrief._legacy_state`, `steps/image.py:91-97`, `RunInput._from_legacy_specs`, `core/state.py:86-96`)은 그대로 동작한다.
- **작업량**: M

### P1-4. 작업 오케스트레이션을 서버로 옮기고 진행 상황을 SSE로 보낸다

- **근거**
  - 이미지 Pod 5개를 차례로 만드는 반복문이 **화면 코드**에 있다(`frontend/src/components/StepPanel.tsx:200-224`). 탭을 닫으면 중간에 멈추고, 다시 열면 `missingPods`로 이어서 만들게 했다(`StepPanel.tsx:198`).
  - 화면은 작업이 끝날 때까지 2초마다 실행 전체를 다시 읽는다(`frontend/src/api.ts:85`, `api.ts:92-106`). 실제 DB에서 가장 큰 실행 상태는 **121,735바이트**이고 그중 `steps.image`가 92,656바이트다(`data/app.db` 측정). 이미지 한 장마다 `prompt` 전문이 저장되기 때문이다(`steps/image.py:108`, `steps/image.py:447`).
  - 이미지 한 장이 끝날 때마다 서버도 같은 크기의 JSON을 읽고 검증하고 다시 쓴다(`runs.py:397-408` → `store.py:138-147`).
- **왜 문제인가**: 사용자 경험과 서버 부하가 모두 "작업 = 요청 하나"라는 가정에 묶여 있다. 생성 결과의 일관성(P0-1)도 화면이 어떤 순서로 부르는지에 달려 있다.
- **개선안**
  1. `POST /runs/{id}/steps/image/generate`(slot 없음)를 **서버가 Pod를 차례로 도는 작업 하나**로 만든다. Pod 사이에 대기 중인 수정 요청을 처리하던 화면 쪽 `drainQueue`는 서버 작업 큐로 옮긴다. 응답은 `202 Accepted` + `Location: /runs/{id}/jobs/{job_id}`.
  2. `GET /runs/{id}/events`(SSE)로 `job.started`, `option.added{slot, option}`, `option.failed{slot, reason}`, `job.finished{error?}`를 보낸다. `JobManager`가 실행별 `asyncio.Queue` 구독자에게 이벤트를 뿌린다. 응답 헤더를 바로 보내고 15초마다 주석 줄(heartbeat)을 보낸다. Cloudflare 경유 동작은 배포 환경에서 먼저 확인하고, 안 되면 지금의 폴링으로 돌아가게 한다.
  3. 폴링을 남긴다면 가벼운 `GET /runs/{id}/job`(job + pending 수 + `updated_at`)과 `If-None-Match`/`ETag`(=`updated_at` 또는 `version`)로 바뀌지 않았으면 304를 돌려준다.
  4. 이미지 `prompt` 전문은 상태에서 빼서 `data/runs/{id}/prompts/{image}.txt`로 옮기거나 응답 모델에서 제외한다(`RunView`).
- **작업량**: L

### P1-5. LLM 호출 경로 5개를 클라이언트 하나로 합친다

- **근거**: 구조화 출력을 받는 경로가 다섯 곳이고, 타임아웃·재시도·동시성 제한이 제각각이다.

  | 호출 | 위치 | 타임아웃 | 재시도 | 세마포어 |
  |---|---|---|---|---|
  | 단계 생성·카피 보정 | `steps/base.py:187-193` | 45초 | `with_retry` 3번 + 대기 | 있음 |
  | 제품 모양 판정 | `steps/image.py:156-157` | 45초 | 없음 | **없음** |
  | 제품 페이지 정리 | `steps/product_page.py:329-338` | 90초 | 없음 | **없음** |
  | 제품 프로필 생성 | `steps/profile.py:92-93`, `159-173` | 135초 | 3번, 대기 없음 | **없음** |
  | 규칙 개선안 | `steps/improve.py:90-101` | 135초 | 3번, 대기 없음 | **없음** |

  mock 분기도 8곳에 흩어져 있다: `steps/base.py:175`, `copy.py:361`, `copy.py:369`, `image.py:138`, `image.py:406`, `profile.py:156`, `improve.py:87`, `product_page.py:376`. 그리고 `get_chat_model()`은 `llm_provider == "mock"`일 때도 `ChatOpenAI`를 만든다(`backend/app/llm.py:25-38`). 분기를 하나라도 빠뜨리면 mock 모드에서 로컬 11434 포트로 요청이 나간다.
- **개선안**: 모든 텍스트·멀티모달 호출이 지나는 `LLMClient` 하나를 둔다. 공급자는 **Vertex(회사 GCP)와 OpenAI 호환 로컬 서버(Ollama/vLLM)만** 둔다(외부 LLM API 금지 정책 유지). mock은 공급자의 하나로 만들어 분기를 없앤다.

  ```python
  class LLMClient(Protocol):
      async def structured(
          self, schema: type[S], *, prompt: str | None = None, variables: dict[str, str] | None = None,
          messages: list[BaseMessage] | None = None, timeout: float | None = None, purpose: str,
      ) -> S: ...

  class LangChainLLM:                       # vertex / openai(로컬) 공용
      def __init__(self, model: BaseChatModel, limiter: asyncio.Semaphore, policy: RetryPolicy): ...
      async def structured(self, schema, *, purpose, **kw):
          async with self.limiter:
              return await self.policy.run(lambda: self._once(schema, **kw), purpose=purpose)

  class MockLLM:                             # 스키마별 예시를 돌려주는 등록식
      def __init__(self, fixtures: dict[type[BaseModel], Callable[..., BaseModel]]): ...
  ```
  `purpose`(예: `"copy.generate"`, `"copy.shorten"`)를 받아 호출 수·지연·실패 이유를 기록한다(P2-4). 단계 코드는 `deps.llm`만 받고 mock인지 모른다. 테스트에서는 `MockLLM`에 원하는 응답·예외를 넣는다.
- **작업량**: M

### P1-6. 카피 보정 실패가 이미 성공한 안을 버리고, 작업 전체에 시간 제한이 없다

- **근거**
  - 카피 보정(`polish_copy`: 과장 표현 보정 1번 + 줄이기 최대 2번씩 병렬)이 `generate_option` 안에 있다(`backend/app/steps/copy.py:357-363`). 그래서 `with_retry`(`base.py:116`)가 감싸는 범위에 들어간다. 보정 호출 하나가 45초 타임아웃에 걸리면, **이미 제대로 받은 카피안까지 버리고** 처음부터 다시 만든다.
  - 카피안 하나의 한 번 시도에 최대 1 + 1 + 2 = 4번 순차 호출(줄이기는 헤드·바디 병렬)이 있고, 각각 45초까지 걸린다. 여기에 3번 재시도와 5·10초 대기가 붙는다. 작업(`_start_job`, `runs.py:300-336`)에는 전체 기한이 없다.
- **개선안**
  - 보정은 "있으면 좋은 것"으로 다룬다. 생성(재시도 대상)과 보정(실패하면 원문을 두고 경고만)을 나눈다.

    ```python
    async def generate_option(...):
        copy = await self.llm.structured(CopyOption, prompt="copy", ...)   # 재시도 대상
        self.check_output(run, slot, copy)
        try:
            await polish_copy(copy, copy_sources(run), llm=self.llm)
        except GenerationError as e:
            copy_warnings.append(f"자동 보정을 건너뜀: {e.user_message}")      # 안은 살린다
        return copy
    ```
  - 작업마다 전체 기한(예: 텍스트 3분, 이미지 Pod당 6분)을 `asyncio.timeout()`으로 건다. 넘으면 그때까지 나온 안만 남기고 실패 이유를 적는다.
- **작업량**: S

### P1-7. 오래 걸리는 AI 요청 세 개가 아직 동기 HTTP라 Cloudflare 100초에 끊긴다

- **근거**: 생성·수정은 Cloudflare 524 때문에 백그라운드 작업으로 바꿨는데(`runs.py:269-271`, `core/state.py:198-200`), 다음은 여전히 요청을 붙잡고 기다린다.
  - 제품 프로필 생성 `POST /profiles/generate`: 한 번에 최대 135초(`steps/profile.py:93`) × 3번(`profile.py:28`, `159-173`) → `backend/app/api/profiles.py:20-31`
  - 규칙 개선안 `POST /templates/{id}/profile/propose`: 135초 × 3번(`steps/improve.py:95`) → `backend/app/api/templates.py:101-117`
  - 제품 페이지 가져오기 `POST /product-pages/import`: 페이지 받기(20초 타임아웃 × 리다이렉트) + LLM 90초(`steps/product_page.py:338`) → `backend/app/api/product_pages.py:28-38`
- **왜 문제인가**: 한 번만 느려도 100초를 넘는다. 화면은 524를 받지만 서버는 계속 돌아서 `add_proposal`이 저장된다(`api/templates.py:115`). 사용자가 다시 누르면 개선안이 하나 더 생기고, 앞의 것은 `rejected`가 된다(`core/templates.py:353-356`). 프로필 생성 결과는 그냥 사라진다.
- **개선안**: P1-4의 `JobManager`를 실행(run)에 묶이지 않은 일반 작업으로 넓힌다(`jobs` 테이블: `id, kind, owner, status, result_json, error, created_at`). 세 엔드포인트는 `202` + job id를 돌려주고, 화면은 같은 방식으로 기다린다.
- **작업량**: M (P1-4와 함께 하면 S)

### P1-8. 비동기 핸들러·미들웨어 안의 동기 I/O를 정리한다

- **근거**
  - 모든 `/api/files`, `/api/uploads` 요청마다 미들웨어가 이벤트 루프에서 동기 SQLite 조회를 한다(`backend/app/main.py:52`). 시안 미리보기 하나에 이미지 5장과 폰트가 있으니 화면 하나에 수십 번이다.
  - `async def` 핸들러가 동기 DB를 직접 부른다: `generate_step`(`runs.py:212` → `store.load_run`, `runs.py:227` → 피드백 INSERT), `revise_option`(`runs.py:479`, `491`), `cancel_job`(`runs.py:371`, `379`), `propose_profile`(`api/templates.py:105`, `115`).
  - 작업 콜백이 이미지 한 장마다 이벤트 루프에서 120KB JSON을 읽고 검증하고 써서 커밋한다(`runs.py:408`).
  - 이벤트 루프 위의 CPU·파일 작업: PIL 축소·JPEG 인코딩(`steps/image.py:124-131`, `steps/profile.py:70-77`의 사진 최대 10장), 참조 사진 읽기(`providers/image.py:275`), 이미지 저장(`providers/image.py:284`), 업로드 저장(`api/product_images.py:74`, 최대 10MB), 8MB 페이지의 정규식 처리(`steps/product_page.py:123-133`).
  - 페이지 받기에서 `body += chunk`(`steps/product_page.py:114-117`)는 바이트열을 매번 새로 만들어, 8MB 기준 복사량이 제곱으로 는다.
- **왜 문제인가**: 이미지 작업이 도는 동안 다른 사용자의 요청·폴링 응답이 그만큼 늦어진다. 동기 `def` 핸들러는 스레드 풀에서 돌아 괜찮지만, 둘이 섞여 있어 규칙이 보이지 않는다.
- **개선안**
  - 규칙을 정한다. "**`async def` 안에서는 I/O를 모두 `await`한다.**" 저장소 계층을 `async`로 만들고, 내부는 `asyncio.to_thread`(SQLite 동기 드라이버 유지)나 SQLAlchemy `AsyncSession` + `aiosqlite`로 구현한다. 지금 규모에는 `to_thread`로 충분하다.
  - PIL·파일 쓰기는 `await asyncio.to_thread(...)`로 감싼다.
  - 파일 인증은 P0-3처럼 라우트 의존성으로 옮기고, 세션 조회 결과를 짧게(30초) 메모리에 캐시한다.
  - `body = bytearray(); body.extend(chunk)`로 바꾼다.
- **작업량**: M

### P1-9. 테스트를 붙일 수 있게 import 시점의 부수 효과를 없앤다

- **근거**: `import app.main`만 해도 폴더를 만들고, DB를 만들고, 시드 템플릿을 넣으면서 사진을 복사하고, 미완료 작업을 정리한다(`backend/app/main.py:13-16`). `core/db.py`도 import할 때 폴더를 만들고 엔진을 만든다(`core/db.py:142-143`). `settings`는 모듈 전역 싱글턴이고(`config.py:50`), 세마포어는 `lru_cache`로 처음 쓴 이벤트 루프에 묶인다(`steps/base.py:182-184`, `providers/image.py:154-156`). 테스트마다 루프를 새로 만들면 "다른 이벤트 루프에 묶였다"는 오류가 날 수 있다.
- **개선안**: `create_app(settings) -> FastAPI` 팩토리와 `lifespan`으로 옮긴다. 엔진·저장소·`LLMClient`·이미지 공급자·`JobManager`를 `app.state.deps`(또는 `Depends`)로 주입한다. 세마포어는 lifespan 안에서 만든다.

  ```python
  def create_app(settings: Settings | None = None) -> FastAPI:
      settings = settings or Settings()

      @asynccontextmanager
      async def lifespan(app: FastAPI):
          deps = await Deps.build(settings)      # 엔진, 마이그레이션, 시드, 공급자, JobManager
          await deps.jobs.recover_interrupted()   # 지금의 clear_unfinished_jobs
          app.state.deps = deps
          yield
          await deps.jobs.shutdown()              # 남은 작업 취소 → JOB_INTERRUPTED 기록
          deps.engine.dispose()

      app = FastAPI(lifespan=lifespan)
      ...
      return app

  app = create_app()   # uvicorn app.main:app 호환
  ```
- **작업량**: M

### P1-10. 분당 생성 횟수가 모든 사용자 공용이다

- **근거**: `_generate_times`는 사용자 구분 없는 전역 `deque` 하나다(`backend/app/core/guard.py:19`, `guard.py:43-53`). 화면은 이미지 단계에서 Pod마다 요청을 하나씩 보낸다(`StepPanel.tsx:207-211`).
- **왜 문제인가**: 두 사람이 동시에 이미지 단계를 돌리면 한 명은 Pod 5개 + 수정 요청 몇 개로 1분 10회 한도를 다 쓰고, 다른 사람은 429를 받는다.
- **개선안**: 한도를 사용자별로(`dict[user_id, deque]`) 두고, 전체 비용 상한은 지금처럼 하루 이미지 장 수로 막는다. P1-4로 이미지 생성이 작업 하나가 되면 "요청 수"보다 "작업 수"를 세는 편이 맞다.
- **작업량**: S

### P1-11. 실행 목록이 사용자의 모든 실행 상태를 통째로 읽는다

- **근거**: `list_runs`가 사용자의 모든 행에서 `state` JSON을 꺼내 `RunState`로 검증한다(`backend/app/core/store.py:181-185`). 그다음 `completed_steps`, `has_html` 등을 계산한다(`api/runs.py:91-109`). 응답에는 `input` 전체도 들어간다(`runs.py:86`).
- **왜 문제인가**: 실행 1개가 최대 120KB이므로, 실행 100개면 목록 한 번에 약 12MB를 검증한다. 목록은 자주 여는 화면이다.
- **개선안**: 목록에 필요한 값(`mood`, `target_id`, `name`, `archived`, `completed_steps`, `has_html`)을 `runs` 표의 칸으로 두고, `save_run`에서 함께 갱신한다. `persona`·`product_name`·`template_id`는 이미 그렇게 하고 있다(`store.py:128-131`). "이 입력으로 새로 만들기"용 `input`은 `GET /runs/{id}/input`으로 따로 받는다.
- **작업량**: S

### P2-1. 상태 코드·응답 모양을 다듬는다

- **근거와 개선안**
  - 앞 단계를 고르지 않아 생성할 수 없을 때 400을 준다(`runs.py:216`, `runs.py:637`, `runs.py:675`, `runs.py:728`). 요청 형식은 맞고 **자원 상태**가 막는 것이므로 409(또는 `422`와 구분되는 `409 precondition`)가 맞다.
  - 백그라운드 작업 시작은 `200` + 실행 전체 대신 `202` + 작업 정보가 맞다(P1-4).
  - 모든 변경 API가 `response_model=RunState`로 실행 전체(최대 120KB, `undo` 스냅샷 포함)를 돌려준다. `undo`는 고칠 단계부터 뒤 단계 전체를 깊은 복사한 것이라(`runs.py:279-290`) 상태가 두 배 가까이 커질 수 있다. 응답용 `RunView`에서는 `undo`를 `can_undo: bool`로 줄이고, `prompt` 전문을 뺀다.
  - 작업 오류 메시지에 예외 원문(`{e}`)을 그대로 붙인다(`runs.py:237`, `runs.py:319`, `runs.py:501`, `api/profiles.py:31`, `api/templates.py:114`, `api/product_pages.py:38`). Vertex 오류 JSON이 화면에 나온다. P0-4의 `user_message`만 보여 주고 원문은 로그와 `job.debug`에 남긴다.
  - 같은 생성 요청을 두 번 보내면 두 번째는 409다(좋다). 다만 분당 횟수 확인과 "수정 요청을 피드백으로 저장"(`runs.py:223-227`)이 잠금(`runs.py:272`)보다 먼저라, 409로 거절된 요청도 분당 횟수를 쓰고 피드백 행을 남긴다. 순서를 "잠금 → 횟수 → 기록"으로 바꾼다.
- **작업량**: S

### P2-2. 되돌리기·선택의 암묵적 규칙을 명시한다

- **근거**
  - `UndoPoint`는 다음 생성이 시작될 때만 바뀐다(`runs.py:279-290`). 그 뒤에 한 선택·직접 수정이 있어도 남아 있어서, 되돌리면 그 사이의 선택이 조용히 사라진다(`runs.py:356-362`는 단계를 통째로 바꿔 넣는다). `image_adjust`는 되돌리지 않는다.
  - 이미 고른 안을 `edited` 없이 다시 고르면 직접 고친 내용이 `kept_edits`에도 남지 않고 지워진다(`backend/app/core/state.py:173-176`).
- **개선안**: 되돌리기 시점 이후 선택이 있었으면 "그 뒤의 선택 N건도 함께 되돌아갑니다"를 응답에 담거나, 선택 때 `undo`를 무효화한다. 선택 API에는 `revert_edit: bool`을 명시적으로 둔다.
- **작업량**: S

### P2-3. 파일과 DB 사이의 어긋남을 줄인다 (split-brain)

- **근거**
  - 진행 상태는 DB(`runs.state`)로 옮겼지만, 문서는 아직 `store.py`가 `state.json`을 읽고 쓴다고 적고 있다(`docs/plan.md:77`). 예전 `state.json` 파일은 지우지 않고(`scripts/import_runs.py:2`) `/api/files`로 노출된다(P0-3).
  - 시안 HTML은 DB(`run.html`)와 파일(`html_input.json`) 두 곳에 있다. 파일은 `mutate_run`의 커밋 **전에** 쓴다(`runs.py:607-613`). 저장이 실패하면 파일만 새것이 된다.
  - `create_run`은 사진을 먼저 복사하고 DB에 넣는다(`store.py:103-116`). 실행을 템플릿으로 저장할 때도 사진을 먼저 복사한다(`core/templates.py:260`). 그 뒤 `ProfileConflict`가 나면 복사본이 남는다(`runs.py:173`). 주석(`runs.py:158`)은 이름 충돌만 먼저 확인한다.
  - 다시 생성해서 버려진 이미지 파일은 지우지 않는다(되돌리기에 필요하므로 지금은 맞다). 정리 기준이 없다.
- **개선안**
  - `RunFiles` 클래스 하나로 실행 폴더 접근을 모은다(`images/`, `product/`, `prompts/`, `html_input.json`). `html_input.json`은 저장하지 말고 ZIP을 만들 때 `build_html_input`으로 다시 만든다. `run.html`도 저장할 필요가 없다. 선택 결과로부터 결정적으로 조립되므로(`core/render.py:46-54`) 미리보기 때 조립하고 캐시 키로 `version`을 쓴다.
  - "어떤 안·되돌리기·템플릿에서도 참조하지 않는 이미지"를 지우는 `scripts/gc_files.py`를 둔다.
  - `scripts/migrate_legacy_files.py`로 `state.json`을 옮긴 뒤 지우고, `plan.md`를 고친다.
- **작업량**: M

### P2-4. 관측성: 호출 수·지연·실패를 남긴다

- **근거**: 로깅 설정이 없고(`logging.basicConfig`나 dictConfig가 없음), 경고는 모듈 로거로만 남는다(`steps/base.py:119`, `141`). 작업·실행 id가 로그에 묶이지 않는다. 비용 추적은 하루 이미지 장 수뿐이다(`core/guard.py:82-87`). 이 파일은 원자적으로 쓰지 않아서 깨지면 0으로 읽힌다(`guard.py:65`). 그러면 한도가 풀린다.
- **개선안**: `LLMClient`·이미지 공급자에서 `purpose, model, latency_ms, attempts, outcome, run_id, job_id`를 구조화 로그로 남긴다. `usage` 표를 DB에 둬서 하루 사용량을 `INSERT`로 센다(원자적, 다중 워커 안전). 이미지 예산은 요청 때 "예약"하고 끝나면 확정한다. 지금은 확인(`guard.py:69-79`)과 증가(`providers/image.py:255`) 사이에 다른 작업이 끼어들 수 있다.
- **작업량**: S~M

### P2-5. 설정·마이그레이션·호환 코드

- **근거와 개선안**
  - `google_cloud_project=""`가 기본값이라 Vertex 모드에서 비어 있으면 첫 호출 때에야 실패한다(`config.py:27`). `vertex_thinking_level`은 아무 문자열이나 받는다(`config.py:30`). 타임아웃 배수(`× 2`, `× 3`)가 코드 곳곳에 있다(`product_page.py:338`, `profile.py:93`, `improve.py:95`). Settings에 `model_validator`로 "vertex면 project 필수"를 넣고, 용도별 타임아웃을 설정 값으로 둔다.
  - 스키마 변경은 `ALTER TABLE`을 손으로 한다(`core/db.py:166-176`). Alembic을 들이거나, 적어도 `schema_version` 표와 번호 붙은 마이그레이션 함수로 바꾼다.
  - 예전 데이터 호환 코드가 모델 안에 쌓여 있다(`core/state.py:86-96`, `steps/image.py:91-97`, `steps/image.py:110-111`, `core/store.py:35-38`, `core/profile.py:226-238`). `RunState`에 `schema_version`을 두고 한 번 일괄 변환한 뒤 지운다.
  - 세션 쿠키에 `secure`가 없다(`api/auth.py:36-38`). 로그인 시도 횟수 제한도 없다. 배포가 HTTPS 뒤이므로 `secure=settings.cookie_secure`를 둔다.
  - `backend/package.json`과 `backend/node_modules`는 쓰이지 않는 파일로 보인다.
  - `scripts/save_pool.py:24`는 없는 run id면 `None`에서 `AttributeError`가 난다.
- **작업량**: S (Alembic 도입은 M)

---

## 3. 목표 아키텍처와 단계별 마이그레이션

### 3-1. 목표 구조

원칙은 셋이다. (1) **도메인은 순수 함수**다. HTTP·DB·LLM을 모른다. (2) **상태를 바꾸는 길은 하나**다. 저장소의 `mutate`만 쓴다. (3) **외부 호출(LLM·이미지)은 클라이언트 하나**를 지나고, 재시도·제한·기록을 거기서 한다.

```
backend/app/
  main.py                 create_app() + lifespan (부수 효과는 여기서만)
  config.py               Settings (+ 검증)
  deps.py                 Deps: engine, repos, llm, images, jobs  (Depends로 주입)

  api/                    얇은 라우터: 권한 → 서비스 → 응답 변환
    schemas.py            요청 DTO, RunView/RunSummary (undo·prompt 제외)
    runs.py               생성·조회·목록·이름/보관
    steps.py              generate(202) / select / revise / keep
    jobs.py               GET job, cancel, GET events(SSE)
    page.py               page preview/save, render, preview, download
    files.py              /files/{run}/images/{name} (소유자 확인)
    templates.py profiles.py feedback.py product_pages.py auth.py
    errors.py             도메인 예외 → HTTP 상태 코드 대응

  domain/                 순수: 입력 → 출력, 예외는 도메인 예외
    state.py              RunState, Steps(pod/copy/image 필드), SlotState[C], Job(basis)
    options.py            PodOption, CopyOption, ImageOption, ImageBrief
    rules/pod.py copy.py image.py   check_pod_plan, check_copy, normalize_brief, check_brief ...
    transitions.py        choose/edit/apply_change/follow_pod_order/reset_after/basis/undo
    render.py             build_html_input, render_crm
    profile.py            ProductProfile

  services/               유스케이스 (도메인 + 저장소 + 외부 호출 조합)
    generation.py         단계별 생성 계획(서버가 Pod를 차례로), 수정 요청
    jobs.py               JobManager: 시작·취소·기한·복구·이벤트 발행
    page_edit.py export.py templates.py feedback.py profile_builder.py improve.py

  steps/                  "안 하나를 만드는 법"만 (LLMClient를 받아 씀)
    pod.py copy.py image.py product_page.py

  infra/
    db.py models.py       SQLAlchemy 모델, 세션
    repositories.py       RunRepo(mutate: CAS 재시도), TemplateRepo, FeedbackRepo, UsageRepo
    files.py              RunFiles, Uploads
    llm.py                LLMClient(Vertex / OpenAI 호환 로컬 / Mock), RetryPolicy, errors
    images.py             ImageProvider(Vertex / pool / placeholder)
```

**작업 흐름 (목표)**

```
POST /runs/{id}/steps/image/generate
  └ api.steps → services.generation.plan_image(run)            # 어떤 Pod를 어떤 순서로
       └ jobs.start(run_id, kind, step, basis=basis(run,"image"))
            ├ repo.mutate: job이 비었는지 확인 + job 기록 + undo   # 원자적 잠금
            └ Task: for pod in plan:                             # 서버가 차례로
                  async with asyncio.timeout(pod_deadline):
                      async for event in steps.image.generate_slot(...):   # 안이 끝나는 대로
                          repo.mutate(add_option if basis 일치)  → events.publish(...)
  ← 202 {job_id}
GET /runs/{id}/events  (SSE)  ← option.added / option.failed / job.finished
```

### 3-2. 단계별 마이그레이션 순서

각 단계는 따로 배포할 수 있고, 앞 단계가 뒤 단계의 안전망이 된다.

| 단계 | 내용 | 관련 항목 | 작업량 |
|---|---|---|---|
| **0. 안전망** | `create_app` + lifespan, 환경 변수로 임시 폴더 지정. 순수 규칙 함수 테스트, mock 모드 API 전체 흐름 테스트(4장) | P1-9 | M |
| **1. P0 수정** | 작업 중 앞 단계 선택 409 + `basis` 기록, `TaskGroup`, `/api/assets`·`/api/files` 인증·소유자 확인, 오류 분류와 재시도 정책 | P0-1~4 | M |
| **2. 도메인 분리** | `_snapshot/_apply_change/_follow_pod_order`를 `domain/transitions.py`로 (그대로 옮기고 테스트 통과 확인), 도메인 예외 + 예외 처리기, `Option[C]`·`Steps` 타입화 (JSON 호환) | P1-1, P1-3 | M |
| **3. 작업 러너** | `JobManager`로 `_start_job/_start_image_job/_running/_stopped` 이전, 잠금을 `run.job` 하나로, 작업 기한, 보정 실패 분리, 프로필·개선안·페이지 가져오기도 작업으로 | P1-2, P1-6, P1-7 | M |
| **4. LLM 클라이언트** | `LLMClient` + `MockLLM`, mock 분기 8곳 제거, LangChain 내부 재시도 끄기, 호출 기록 | P1-5, P2-4 | M |
| **5. 저장소** | `runs.version` + CAS `mutate`, 목록용 칸, `async` 저장소(`to_thread`), 파일 미들웨어 → 라우트, Alembic | P1-2, P1-8, P1-11, P2-5 | M |
| **6. 서버 오케스트레이션 + SSE** | 이미지 Pod 순회를 서버로, `/events`, 응답 `RunView` 축소, `prompt` 분리, 사용자별 횟수 제한 | P1-4, P1-10, P2-1 | L |
| **7. 정리** | `html`/`html_input.json` 저장 제거, 파일 GC, 호환 코드 일괄 변환 후 제거, 문서 갱신 | P2-2, P2-3, P2-5 | M |

권장하지 않는 것: 지금 규모(워커 1개, 사용자 수 명)에서 Celery·Redis 같은 외부 큐를 들이는 것. `JobManager` + DB `jobs` 표로 충분하다. 워커를 늘려야 할 때 5단계의 CAS와 DB 잠금이 그 준비가 된다.

---

## 4. 테스트 전략

### 4-1. 층과 도구

| 층 | 대상 | 도구 | 실행 시간 목표 |
|---|---|---|---|
| 단위 (순수) | `domain/rules`, `transitions`, `render`, `ProductProfile` 검증, `product_page`의 주소·텍스트 함수 | `pytest`, 표 기반 `parametrize` | 1초 미만 |
| 서비스 | `JobManager`(취소·기한·실패 복원), `RetryPolicy`, `mutate` 충돌 | `pytest` + `anyio`, `MockLLM`, 가짜 이미지 공급자 | 수 초 |
| API 흐름 | mock + placeholder 모드로 ①→④ 전체, 권한, 상태 코드 | `httpx.AsyncClient(transport=ASGITransport(app))`, 임시 `DATA_DIR`·`DB_PATH`·`UPLOAD_DIR` | 10초 안팎 |
| 회귀 (호환) | 실제로 쌓인 예전 실행 JSON이 지금 모델로 읽히는지 | `tests/fixtures/runs/*.json` (개인 정보 없는 것만) | 1초 |
| 품질 평가 (CI 밖) | 실제 Vertex로 고정 입력 N건 → 경고 비율·글자 수 초과율·재시도 수 | `scripts/eval.py`, 결과를 CSV로 | 수동 |

0단계에서는 import 부수 효과가 남아 있으므로 `conftest.py`가 **import 전에** 환경 변수를 지정한다. `pydantic-settings`가 `DATA_DIR`, `DB_PATH`, `UPLOAD_DIR`, `LLM_PROVIDER`, `IMAGE_PROVIDER`를 읽는다(`config.py:9-47`). `create_app`이 생기면 `Settings(...)`를 직접 넘긴다.

```python
# tests/conftest.py
import os, pytest

@pytest.fixture(scope="session", autouse=True)
def _env(tmp_path_factory):
    root = tmp_path_factory.mktemp("data")
    os.environ.update(
        DATA_DIR=str(root / "runs"), DB_PATH=str(root / "app.db"), UPLOAD_DIR=str(root / "uploads"),
        LLM_PROVIDER="mock", IMAGE_PROVIDER="placeholder", GENERATE_LIMIT_PER_MINUTE="1000",
    )

@pytest.fixture
async def client():
    from app.main import app                      # create_app 이후: create_app(Settings(...))
    from app.core.auth import set_user
    set_user("tester", "pw1234")
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t") as c:
        r = await c.post("/api/auth/login", json={"username": "tester", "password": "pw1234"})
        assert r.status_code == 200
        yield c
```

### 4-2. 먼저 쓸 테스트 10개

순서는 "고치기 전에 지금 동작을 고정"하는 것부터, 그다음 P0 수정을 검증하는 것이다.

1. **`pod_rules` 표 검사**: n=1~10에서 `min_moved`, `min_layouts`, `min_headline_types`, `max_same_headline_type`가 주석의 식(`core/domain.py:40-43`)과 같은지. 원본 기준 n=5 → (3, 4, 4, 2).
2. **카피 근거 검사, 실측 사례 고정**: `missing_conditions("…", "ANC ON 기준 최대 26시간 음악을 들어보세요.", "음악 재생 최대 6시간(충전 케이스와 함께 사용 시 최대 26시간)")`가 26을 잡는다(`steps/copy.py:146-157` 주석의 실측). `unsourced_numbers("80", "8")`는 `["80"]`(`copy.py:112-120`). `unsourced_claims("배터리 걱정 없이", spec)`는 스펙에 "걱정"이 없을 때만 잡는다.
3. **`check_pod_plan`**: 같은 레이아웃 연속, 이동 Pod 부족, 레이아웃 종류 부족을 각각 하나씩 경고한다.
4. **`SlotState.choose`의 수정본 보존**: 0번 고치기 → 1번 고르기 → 0번 다시 고르기에서 수정본이 돌아온다(`core/state.py:173-181`). 같은 번호를 `edited` 없이 고르면 지워지는 현재 동작도 테스트로 드러내 둔다(P2-2).
5. **전이 규칙 `_apply_change`**: (a) 카피 헤드를 바꾸면 그 Pod 이미지 슬롯에 `COPY_CHANGED`가 붙는다. (b) ①에서 L4 → L3로 바꾸면 `4:3` 이미지에 화면비 경고가 붙는다(`runs.py:557-586`). 2단계에서 `domain/transitions.py`로 옮길 때 이 테스트가 안전망이다.
6. **API 전체 흐름 (mock)**: `POST /runs` → `pod` 생성 → job이 끝날 때까지 `GET` → 선택 → `copy` → Pod마다 `image` → `render` → `download` ZIP에 `index.html`과 `images/*`가 있다. HTML 안에 `/api/`가 남지 않는다(`runs.py:766`).
7. **동시성 회귀 (P0-1)**: 카피 생성을 시작해 둔 채(가짜 LLM이 `asyncio.Event`를 기다리게 함) ① 선택을 바꾸면 409가 난다. 수정 전에는 이 테스트가 실패해야 한다.
8. **실패 격리 (P0-2)**: 가짜 이미지 공급자가 Pod A에서는 항상 실패하고 Pod B에서는 느리게 성공하게 한다. 작업이 실패로 끝난 뒤 Pod B 슬롯에 새 안이 붙지 않는지, 공급자 호출 수가 더 늘지 않는지 본다.
9. **재시도 정책 (P0-4)**: `MissingReference`는 1번만 호출한다. `RateLimited`는 3번 호출하고 대기를 `monkeypatch`한 `asyncio.sleep`으로 확인한다. `CopyStep`에서 보정 호출이 타임아웃이어도 안이 살아남는다(P1-6).
10. **권한과 SSRF**: 다른 사용자의 실행 `GET`·`select`·파일이 404다(P0-3 수정 뒤 파일 포함). `page_url`이 `http://169.254.169.254/`, `https://evil.com/sec/x/y/`를 거절하고, `httpx.MockTransport`로 samsung.com → 다른 호스트 리다이렉트를 주면 `_get`이 `None`이다(`steps/product_page.py:78-86`, `103-111`).

### 4-3. 그다음

- **호환 회귀**: `data/app.db`의 실제 실행 몇 건을 익명화해 `tests/fixtures/runs/`에 두고, 모두 `RunState.model_validate_json`을 통과하는지 확인한다. P1-3 타입화와 P2-5 호환 코드 제거 때 데이터가 깨지지 않게 막는다.
- **프롬프트 조립 스냅샷**: `build_image_prompt`(`steps/image.py:284-319`)와 `RunInput.format()`(`core/state.py:139-151`)의 출력을 스냅샷으로 저장한다. 프롬프트 파일이나 프로필을 고칠 때 의도하지 않은 변화를 diff로 본다.
- **CI**: `uv run pytest -q`와 `ruff`, `pyright`(타입화 뒤 `basic` → `standard`)를 GitHub Actions에서 돌린다. 외부 호출은 테스트에서 막는다. `LLM_PROVIDER`가 mock이 아니면 테스트가 바로 실패하게 해서, Vertex 호출이 CI에서 새지 않게 한다.
