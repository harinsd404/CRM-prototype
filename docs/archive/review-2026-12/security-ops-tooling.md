# 보안 · 운영 · 개발 도구 개선안

> 범위: `backend/`(FastAPI), `frontend/`(React+Vite), `infra/`, `.github/`. 코드는 수정하지 않았고, 읽은 코드 기준으로 작성했다.
> 제약: 외부 LLM API는 쓰지 않고 회사 GCP Vertex AI(ADC)만 쓴다. 아래 제안은 모두 이 제약 안에서 한다.

## 1. 한 줄 요약과 현재 상태 진단

**한 줄 요약: 입력 검증과 SSRF 방어, 로그인 필요 여부 검사는 프로토타입치고 탄탄하다. 그러나 "로그인한 사용자끼리의 격리"(파일 서빙), "비용 상한의 신뢰성"(가드가 메모리·비원자적 파일), "운영 최소 장치"(백업, 로그, 시크릿 쿠키, CI, 테스트)가 비어 있다. 사내 시연용으로는 P0 두 건만 막으면 되고, 나머지는 P1 묶음(CI + 테스트 + 로깅 + 백업)이 완성도를 가장 크게 올린다.**

잘 되어 있는 점 (검증함)

| 항목 | 근거 | 평가 |
|---|---|---|
| SSRF 방어 | `backend/app/steps/product_page.py:81`(호스트 허용 목록), `:108`(리다이렉트 재검사), `:178`(`follow_redirects=False`), `:260`(이미지는 `images.samsung.com` 고정) | 사용자 URL을 그대로 fetch하지 않는다. 호스트가 고정이라 DNS rebinding도 의미가 없다. |
| 경로 조작 | `core/store.py:16`(run id 정규식), `:17`(업로드 파일명 `^[0-9a-f]{32}\.(png\|jpg\|jpeg\|webp)$`), StaticFiles가 `..` 차단 | 사용자가 준 문자열로 파일 경로를 만드는 곳이 없다. |
| 실행(Run) 접근 제어 | `api/runs.py:52-57` `_get_run`이 `load_run(run_id, user.id)`로 소유자 검사, 남의 것은 404 | 모든 `/runs/{id}/...` 엔드포인트가 이 함수를 거친다. |
| 비밀번호 해시 | `core/auth.py:17-31` scrypt + 16바이트 salt + `hmac.compare_digest` | 방식은 적절하다. 파라미터가 낮은 편(아래 S-8). |
| 세션 쿠키 | `api/auth.py:36-38` `httponly`, `samesite=lax` | 기본은 갖췄다. `Secure`가 없다(S-3). |
| 생성 HTML 이스케이프 | `core/render.py:9` `autoescape=True`, `templates/crm.html.j2`에 `\|safe`·`<script>` 없음, `ImageAdjust` 수치는 범위 제한(`core/state.py:213-215`) | 현재 코드에서 XSS 경로는 찾지 못했다. 방어는 한 겹뿐이다(S-4). |
| CORS | 설정 없음. 개발은 Vite 프록시(`frontend/vite.config.ts`), 배포는 같은 출처 | 열린 CORS가 없어 안전하다. |
| 시크릿 | `.gitignore`에 `.env`, `backend/data/`. LLM 키가 없고 ADC만 쓴다 | 저장소에 넣을 키 자체가 없다. |

없는 것: 테스트 0개(`git ls-files | grep -c test` = 0), CI 없음, lint/타입 설정 없음, 구조화 로그·요청 ID·LLM 호출 추적 없음, 백업 없음, Makefile/compose 없음, `backend/package.json`은 npm init 찌꺼기(스크립트가 `echo "Error"`).

---

## 2. 문제 목록

우선순위: **P0** 취약점·사고 위험 / **P1** 완성도를 크게 올림 / **P2** 다듬기. 작업량: S(≤반나절) / M(1~2일) / L(3일+).

### S-1. [P0] 생성 이미지·업로드 파일이 "로그인만 하면" 누구 것이든 읽힌다 (수평 권한 상승) — 작업량 S~M

**근거 (취약 경로를 끝까지 따라감)**
1. `backend/app/main.py:70` — `StaticFiles(directory=settings.data_dir)`를 `/api/files`에 마운트한다. `data_dir`은 `data/runs`(`config.py:44`) 전체다.
2. `main.py:39-55` `RequireLoginForFiles`는 쿠키가 **유효한 사용자 것인지만** 본다(`user_from_token(...) is None`). 요청 경로의 `run_id`가 그 사용자 소유인지는 보지 않는다.
3. 반면 JSON API는 `api/runs.py:54`에서 `row.user_id` 소유 검사를 한다. 즉 같은 데이터에 두 가지 접근 규칙이 공존한다.
4. `/api/uploads/{32hex}.png`(`main.py:72`)도 마찬가지다. 업로드 파일명이 UUID라 추측은 어렵지만, 이미지 URL이 이메일·메신저로 공유되면 로그인한 누구나 열 수 있다.

**시나리오**: 사용자 B가 A의 `run_id`(`20261201-153000-ab12cd` 형식, `store.py:98`, 엔트로피는 초 단위 시각 + 24비트뿐)를 알게 되면 `/api/files/<run_id>/images/…`, 그리고 `/api/files/<run_id>/product/…`(공식 제품 사진 사본), 예전 형식 `state.json`·`html_input.json`(`import_runs.py`가 말하는 레거시 파일)을 그대로 내려받는다. 시안 이미지는 출시 전 제품 정보라 사내에서도 사용자 간 분리가 의미가 있다.

**개선안**: 정적 마운트를 없애고 소유자 검사를 하는 라우트로 바꾼다.

```python
# api/files.py
from fastapi import APIRouter
from fastapi.responses import FileResponse
from app.api.auth import CurrentUser
from app.core import store

router = APIRouter(tags=["files"])
_ALLOWED = {"images", "product"}

@router.get("/files/{run_id}/{kind}/{name}")
def run_file(run_id: str, kind: str, name: str, user: CurrentUser):
    if kind not in _ALLOWED or name != Path(name).name:
        raise HTTPException(404)
    if store.load_run(run_id, user.id) is None:      # 소유자 검사
        raise HTTPException(404)
    path = store.run_dir(run_id) / kind / name
    if not path.is_file():
        raise HTTPException(404)
    return FileResponse(path, headers={"Cache-Control": "private, max-age=3600",
                                       "X-Content-Type-Options": "nosniff"})
```

- `main.py`의 `/api/files` 마운트와 `RequireLoginForFiles`의 `/api/files/` 항목을 제거한다. `state.json` 같은 파일은 `kind` 허용 목록으로 자연히 막힌다.
- `/api/uploads`는 파일명이 UUID이고 템플릿 사진을 모든 사용자가 공유하므로(`db.py:77` 주석) 로그인만 요구하는 현행을 유지해도 된다. 대신 S-5의 정리·검증을 한다.
- 부수 효과: `RequireLoginForFiles`가 손으로 쿠키를 파싱하는 코드(`main.py:45-51`)가 사라진다.

---

### S-2. [P0] 이미지 비용 상한이 "실패 시 열림"이고 경합에 약하다 — 작업량 S~M

**근거**
- `core/guard.py:61-66` — `usage.json`이 깨져 있으면(`json.JSONDecodeError`) **0을 돌려준다**. 즉 파일이 손상되면 일일 한도가 리셋된다.
- `guard.py:82-87` — `count_image_call`이 읽고-더하고-쓰는 과정에 잠금이 없고 `write_text`는 원자적이지 않다. 이미지 호출은 비동기로 동시 실행되므로(`image_concurrency`, `providers/image.py:243-259`) 카운트가 유실되고, 쓰는 도중 서버가 죽으면 파일이 잘려 위 리셋이 발생한다.
- `guard.py:69-79` — 한도 확인은 "생성 시작 시점에 한 번"이다. 서로 다른 run 두 개가 동시에 `check_image_budget`을 통과하면(`api/runs.py:225`) 합이 한도를 넘을 수 있다. 429 재시도도 `count_image_call`이 응답당 1회라 재시도 폭주 시 사전 점검 값과 어긋난다.
- `guard.py:43-53` — 분당 생성 한도 10회가 **서버 전체 공용**이다(`_generate_times`는 사용자 구분이 없다). 한 사용자가 연타하면 다른 사용자가 전부 429를 받고, 반대로 한 사용자가 한도를 다 쓰는 것을 막을 수단은 없다.
- 텍스트 LLM(`llm.py:14-25`, `max_retries=2`)은 호출 수·토큰·비용 집계가 전혀 없다. 한도가 이미지에만 있다.
- 멀티 프로세스: `_busy_runs`(`guard.py:18`)와 `_generate_times`가 프로세스 메모리다. 지금 systemd 유닛은 워커 1개라 괜찮지만(`deploy.sh:48`), `--workers 2`나 `--reload` 재시작 순간에 잠금이 사라진다. 이 제약은 코드나 문서 어디에도 적혀 있지 않다.

**시나리오**: 시연 직전 서버가 OOM·전원 차단으로 죽어 `usage.json`이 0바이트가 된다 → `images_used_today()`가 0 → 하루 한도 100장이 무의미해지고 "재시도 포함" 비용 상한이 사라진다.

**개선안**: 사용량을 SQLite 테이블로 옮겨 트랜잭션으로 증가·확인하고, 예약(reserve) → 확정(commit) 방식으로 한다. 파일을 유지한다면 최소한 아래 세 가지를 한다.

```python
# guard.py (최소 수정)
_usage_lock = threading.Lock()

def images_used_today() -> int:
    try:
        usage = json.loads(_usage_path().read_text(encoding="utf-8"))
    except FileNotFoundError:
        return 0
    except json.JSONDecodeError:
        # 손상 = 모른다. 한도를 푸는 쪽이 아니라 막는 쪽으로 실패한다
        logger.error("usage.json 손상: 오늘 한도를 모두 쓴 것으로 본다")
        return settings.image_daily_limit
    return usage["images"] if usage.get("date") == date.today().isoformat() else 0

def count_image_call() -> None:
    with _usage_lock:
        path = _usage_path()
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps({"date": date.today().isoformat(), "images": images_used_today() + 1}))
        os.replace(tmp, path)                      # 원자적 교체
```

- 사용자별 분당 한도: `deque`를 `dict[int, deque]`로 바꾸고 `check_generate_rate(user.id)`로 받는다.
- 텍스트 호출도 같은 방식으로 `llm_calls`를 센다(O-2의 호출 로그에서 합산하면 된다).
- Vertex 쪽에서도 방어한다: GCP 콘솔에서 해당 프로젝트의 Vertex AI 쿼터(분당 요청)와 예산 알림(Billing budget alert)을 건다. 앱 가드는 1차, GCP 예산은 최종 안전망이다.
- 워커 수 제약을 `infra/README.md`와 `guard.py` 상단 주석에 명시한다("프로세스 1개 전제").

---

### S-3. [P1] 로그인 보호가 약하다: 시도 제한 없음, `Secure` 쿠키 없음, 세션 토큰이 평문 — 작업량 S~M

**근거**
- `api/auth.py:31-39` — `/auth/login`에 시도 횟수 제한이 없다. `guard.check_generate_rate`는 생성 엔드포인트에만 걸려 있다. `scripts/add_user.py:19`는 비밀번호 4자만 요구한다. 4자 비밀번호 + 무제한 시도면 사내망 안에서 무차별 대입이 가능하다. scrypt `n=2**14`(`auth.py:14`)가 느린 편이 아니어서 초당 수백 회는 나온다.
- `api/auth.py:36-38` — `set_cookie`에 `secure=True`가 없다. 배포는 Cloudflare(HTTPS) 뒤의 HTTP 서버(`0.0.0.0:7777`, `deploy.sh:48`)다. 브라우저↔Cloudflare는 TLS지만, 내부망에서 `http://<LXC IP>:7777`로 직접 접속하면 쿠키가 평문으로 오간다. 앱은 `0.0.0.0`에 바인딩해 둘 다 열려 있다.
- `core/auth.py:51-52` — 세션 토큰을 DB에 **그대로** 저장한다. `app.db`나 백업이 유출되면 14일간 유효한 모든 세션이 즉시 탈취된다. 해시(SHA-256)로 저장하면 막힌다.
- `core/auth.py:49` — 존재하지 않는 아이디는 scrypt를 건너뛰어 응답이 빠르다. 아이디 존재 여부를 시간 차로 알 수 있다.
- `core/auth.py:53` — 만료 세션 청소가 로그인 때만 일어난다. 비밀번호 변경(`set_user`, `:34-42`) 시 기존 세션을 폐기하지 않는다.
- CSRF 토큰이 없다. 현재는 `SameSite=Lax` + JSON 본문만 받는 FastAPI(엄격한 Content-Type 검사)로 사실상 막힌다. 다만 `insert.team`의 형제 서브도메인은 same-site라 Lax가 막아 주지 못한다.

**개선안**

```python
# api/auth.py
response.set_cookie(auth.SESSION_COOKIE, token, max_age=..., httponly=True,
                    samesite="lax", secure=settings.cookie_secure, path="/")
# config.py: cookie_secure: bool = False  →  deploy 시 .env에 COOKIE_SECURE=true
```

```python
# core/auth.py: 토큰은 해시로 저장, 비밀번호 변경 시 세션 폐기, 더미 해시로 시간 균일화
_DUMMY = hash_password("dummy-password")
def login(username, password):
    with session_scope() as db:
        user = db.scalar(select(User).where(User.username == username))
        ok = verify_password(password, user.password_hash if user else _DUMMY)
        if not (user and ok):
            return None
        token = secrets.token_urlsafe(32)
        db.add(LoginSession(token=hashlib.sha256(token.encode()).hexdigest(), ...))
        return token        # DB에는 해시, 쿠키에는 원본
```

- 로그인 시도 제한: 사용자명+IP 기준 5분에 10회(메모리 딕셔너리로 충분, 워커 1개 전제). 초과 시 429.
- 비밀번호 최소 길이를 10자로 올리고, scrypt를 `n=2**15` 정도로 올린다(해시 문자열에 파라미터가 없어 `scrypt$n$r$p$salt$digest` 형식으로 바꿔야 기존 계정이 유지된다. 구 형식은 로그인 성공 시 재해시).
- Origin 검사 미들웨어 한 겹을 둔다(P2): 상태 변경 요청에서 `Origin`이 있으면 `Host`와 같은지 확인한다.
- 비밀번호를 argv로 받는 `add_user.py`는 셸 히스토리에 남는다. `getpass.getpass()`로 받도록 바꾼다.

---

### S-4. [P1] 시안 미리보기가 로그인 쿠키가 걸린 같은 출처에서 샌드박스 없이 열린다 — 작업량 S

**근거**: `frontend/src/components/HtmlPreview.tsx:200-209`의 `<iframe>`에 `sandbox`가 없고, `HtmlPreview.tsx:185`는 같은 미리보기를 `target="_blank"`로 최상위 문서로 연다. 서버(`api/runs.py:649-657`)는 `Content-Security-Policy` 없이 `text/html`을 내려준다. 현재는 `autoescape=True`(`core/render.py:9`)라 `persona`·`product_name`·카피에 `<script>`를 넣어도 이스케이프된다(템플릿에 `|safe` 없음을 확인함). 즉 **지금은 취약점이 아니다.** 하지만 방어가 템플릿 설정 한 겹이다.

**시나리오**: 누군가 템플릿에 `|safe`를 붙이거나 `Markup()`을 쓰는 순간, LLM이 만든 문자열이나 삼성닷컴에서 가져와 프롬프트로 흘러간 텍스트(`product_page.py`)가 `/api/runs/..` 와 같은 출처에서 실행되어 인증된 API를 호출할 수 있다. 시안은 ZIP으로 외부에 전달되므로 문제가 더 커진다.

**개선안 (두 곳 모두)**
1. 응답 헤더 — 최상위로 열릴 때와 iframe 모두에 적용된다.
```python
# api/runs.py preview()
return HTMLResponse(_with_base(run.html), headers={
    "Content-Security-Policy": "default-src 'none'; img-src 'self' data:; "
                               "style-src 'unsafe-inline'; font-src 'self'; base-uri 'none'; form-action 'none'",
    "X-Content-Type-Options": "nosniff",
})
```
2. iframe — 템플릿에 스크립트가 없으므로 스크립트를 끈다. `FrameCrop.tsx`·`HtmlPreview.tsx`가 `contentDocument`에 접근하므로 `allow-same-origin`은 유지해야 한다.
```tsx
<iframe sandbox="allow-same-origin" referrerPolicy="no-referrer" ... />
```
(`allow-same-origin`만 주고 `allow-scripts`를 주지 않으면 안의 스크립트는 실행되지 않는다. 편집 오버레이가 iframe 안에 DOM을 직접 붙이는 방식이라면 부모 쪽에서 하므로 영향이 없다. 적용 후 수정 화면 동작을 한 번 확인한다.)

추가로 앱 전체에 `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: same-origin`을 미들웨어로 붙인다(Cloudflare 변환 규칙으로 해도 된다).

---

### S-5. [P1] 업로드: 본문을 전부 메모리로 읽은 뒤 크기를 검사하고, 내용은 검증하지 않으며, 정리도 없다 — 작업량 S

**근거 (`api/product_images.py:60-75`)**
- `data = await request.body()`(`:66`)가 크기 확인(`:69`)보다 먼저다. 로그인한 사용자가 수 GB를 보내면 서버 메모리가 먼저 찬다(Cloudflare 무료 플랜은 100MB 제한이 있으나 내부 IP 직접 접속은 제한이 없다).
- 파일 형식은 클라이언트가 보낸 `Content-Type`만으로 정한다(`:63-64`). 확장자 `.png`로 저장되지만 내용이 HTML이어도 통과한다. 이후 `/api/uploads/`(StaticFiles)가 확장자로 MIME을 정하므로 브라우저가 스니핑해 실행할 위험은 낮지만, 이미지 모델에 그대로 전달되므로(`:15` 주석) 깨진 파일이 Vertex 호출을 낭비한다.
- 반면 `api/product_pages.py:60-66`은 Pillow로 형식을 확인한다. 직접 업로드만 확인이 없어 두 경로가 다르다.
- 사용자별 용량 한도가 없고 `data/uploads`는 지워지지 않는다(참조 끊긴 파일 정리 코드 없음). 현재 `data/uploads`에 74개 항목이 있다.

**개선안**
```python
# Content-Length 선검사 + 스트리밍 누적 검사 + Pillow 확인
limit = int(settings.upload_max_mb * 1024 * 1024)
if int(request.headers.get("content-length", 0)) > limit:
    raise HTTPException(413, ...)
chunks, size = [], 0
async for chunk in request.stream():
    size += len(chunk)
    if size > limit:
        raise HTTPException(413, ...)
    chunks.append(chunk)
data = b"".join(chunks)
try:
    with Image.open(io.BytesIO(data)) as im:
        im.verify()
        suffix = _SAVE_FORMATS[im.format]       # 확장자는 실제 형식으로 정한다
except Exception:
    raise HTTPException(415, "이미지 파일이 아닙니다.")
```
- Pillow `Image.MAX_IMAGE_PIXELS`를 명시한다(압축 폭탄 방지, 기본은 경고만 낸다). `settings.upload_max_mb`와 함께 환경 설정으로 둔다.
- 정리: 월 1회 `scripts/gc_uploads.py`로 DB(`TemplateImage.file`, 실행의 `product_images`)가 참조하지 않는 30일 지난 파일을 삭제한다. nginx/Cloudflare 쪽에서도 `client_max_body_size`로 이중 방어한다.

---

### S-6. [P1] 로그·관측: 호출 추적, 요청 ID, 비용 기록이 없다 — 작업량 M

**근거**
- `logging.basicConfig`/`dictConfig`가 어디에도 없다(전체 grep 결과 없음). 모듈마다 `logging.getLogger(__name__)`만 쓰므로 `logger.info`는 출력되지 않고 `warning` 이상만 uvicorn 기본 설정 덕에 보인다. 어느 사용자가 어느 run에서 몇 번 호출했는지 알 수 없다.
- LLM 호출(`llm.py`, `steps/base.py:119,141`)에 모델·지연·토큰·재시도 횟수 기록이 없다. 이미지는 호출 횟수만 `usage.json`에 센다(`guard.py:82`).
- `api/runs.py:60-66` `_log_request`는 피드백 DB용이지 운영 로그가 아니다.
- `/api/health`(`main.py:77-86`)는 인증 없이 모델명과 오늘 사용량을 노출한다(사소하지만 외부 노출 경로(Cloudflare)에서는 불필요).
- 오류 응답에 내부 예외 문자열을 그대로 붙인다: `api/product_pages.py:38` `f"...\n{e}"`, `api/templates.py:114`. Vertex 오류(프로젝트 ID, 리소스 이름 등)가 사용자 화면에 나갈 수 있다.

**개선안 (의존성 없이 stdlib만으로)**
```python
# app/logging_setup.py
import contextvars, json, logging, time, uuid
request_id = contextvars.ContextVar("request_id", default="-")

class JsonFormatter(logging.Formatter):
    def format(self, r):
        return json.dumps({"t": self.formatTime(r), "lvl": r.levelname, "logger": r.name,
                           "msg": r.getMessage(), "rid": request_id.get(),
                           **getattr(r, "extra", {})}, ensure_ascii=False)

def setup(): 
    h = logging.StreamHandler(); h.setFormatter(JsonFormatter())
    logging.basicConfig(level=settings.log_level, handlers=[h], force=True)
```
```python
# main.py: 요청 ID + 접근 로그 미들웨어
@app.middleware("http")
async def access_log(request, call_next):
    rid = request.headers.get("x-request-id") or uuid.uuid4().hex[:12]
    request_id.set(rid); t = time.perf_counter()
    response = await call_next(request)
    response.headers["x-request-id"] = rid
    logging.getLogger("access").info("%s %s %s", request.method, request.url.path, response.status_code,
        extra={"extra": {"ms": round((time.perf_counter()-t)*1000)}})
    return response
```
- LLM 호출 로그(한 줄 = 한 호출): `{"kind":"llm|image","model":..,"step":..,"run_id":..,"user_id":..,"ms":..,"input_tokens":..,"output_tokens":..,"retries":..,"status":"ok|429|timeout"}`. LangChain은 `response.usage_metadata`, google-genai는 `response.usage_metadata`에 토큰 수가 있다. 이 로그를 SQLite `llm_calls` 테이블로 같이 저장하면 일/사용자/단계별 비용 리포트와 S-2의 한도를 한 곳에서 해결한다. 프롬프트·응답 본문은 로그에 남기지 않는다(제품 정보, 개인정보 가능성).
- 오류 응답에는 요청 ID만 보여 주고 상세는 로그로 본다(`detail="... (참조 ID: {rid})"`).
- `/api/health`는 `status`만 공개하고, 상세는 `/api/health/detail`(로그인 필요)로 옮긴다.
- 서비스 로그는 `journalctl -u crm -o cat`으로 이미 모인다. systemd 저널 용량 제한(`SystemMaxUse=500M`)을 확인한다.

---

### S-7. [P1] 데이터 백업이 없다 — 작업량 S

**근거**: 상태가 `backend/data/`(`app.db`, `runs/`, `uploads/`, `usage.json`)에만 있고(`config.py:44-46`) `.gitignore`가 제외한다. 배포 서버는 LXC 하나(`docs/setup.md:236`), 복구 계획은 문서에 없다. WAL 모드(`db.py:149`)라서 `app.db`만 `cp`하면 `-wal`이 빠져 일관되지 않은 복사가 된다. DB 마이그레이션 도구도 없어 컬럼 추가를 손코드로 한다(`db.py:166-176`).

**시나리오**: LXC 디스크 오류 또는 `rm -rf` 실수 → 사용자 계정, 템플릿 버전 이력, 피드백, 모든 실행이 사라진다. 템플릿 프로필 버전과 피드백은 재생성이 불가능한 사람의 작업물이다.

**개선안**: SQLite 온라인 백업 API로 DB를 복사하고, 파일은 rsync 또는 tar로 묶어 Proxmox 호스트/NAS/GCS 버킷에 보낸다.

```bash
# infra/backup.sh  (cron: 0 3 * * *)
set -euo pipefail
D=/opt/crm/backend/data; OUT=/var/backups/crm/$(date +%F); mkdir -p "$OUT"
sqlite3 "$D/app.db" ".backup '$OUT/app.db'"                 # WAL에서도 일관된 스냅샷
tar -C "$D" -czf "$OUT/files.tgz" runs uploads usage.json
find /var/backups/crm -mindepth 1 -maxdepth 1 -mtime +14 -exec rm -rf {} +
# 선택: gcloud storage cp -r "$OUT" gs://<회사-버킷>/crm-backup/   (회사 GCP 안에서만)
```
- 복구 절차를 `docs/setup.md`에 5줄로 적고 한 번 실제로 복원해 본다(복원해 보지 않은 백업은 백업이 아니다).
- Proxmox 쪽 LXC 스냅샷/vzdump가 이미 있다면 그 사실을 문서에 적는 것만으로 충분하다. 어느 쪽이든 "누가 언제 무엇을"이 문서에 있어야 한다.

---

### S-8. [P1] 배포 스크립트가 root로 전부 하고, 실패를 삼키고, 되돌릴 수 없다 — 작업량 M

**근거 (`infra/deploy.sh`)**
- `:23` `git pull --ff-only || true` — pull이 실패해도(충돌·네트워크) 옛 코드로 계속 빌드·재시작하고 "완료"를 출력한다. 갱신됐다고 착각하게 만든다.
- `:16`, `:20` — `curl ... | bash`, `curl ... | sh`로 nodesource·uv 설치 스크립트를 root로 실행한다. 버전 고정과 체크섬이 없다.
- `:33` `uv sync` — `--frozen`이 없어 `uv.lock`과 `pyproject.toml`이 어긋나면 조용히 새 버전을 풀 수 있다. 프론트는 `--frozen-lockfile`을 쓰는데(`:38`) 백엔드와 비대칭이다.
- `:44-52` systemd 유닛: `User=` 없음(root로 실행), `--host 0.0.0.0`(Cloudflare 터널이면 `127.0.0.1`로 충분), 하드닝 옵션 없음, `EnvironmentFile`도 없다.
- `:29` `sed -i`로 `.env`를 고친다. 공백·특수문자가 든 `BASE_PATH`는 깨진다.
- `:59` 헬스 체크 실패 시 이전 버전으로 돌아가는 경로가 없다. 새 코드가 DB를 이미 마이그레이션(`db.py:166`)했을 수 있어 단순 롤백도 안전하지 않다.
- `infra/llm/start-vllm.sh:12` `vllm/vllm-openai:latest` — 고정되지 않은 이미지. (현재 보류 상태이므로 P2.) `--api-key`도 없다. `127.0.0.1` 바인딩(`:10`)과 IAP 터널은 올바른 선택이다.

**개선안**
```bash
# deploy.sh 변경 요지
OLD=$(git -C "$APP_DIR" rev-parse HEAD)
git -C "$APP_DIR" pull --ff-only          # || true 제거: 실패하면 중단
/opt/crm/infra/backup.sh                    # 배포 전 백업 (S-7)
( cd backend && uv sync --frozen )
...
if ! curl -fs --retry 5 --retry-delay 2 "http://127.0.0.1:$PORT$BASE_PATH/api/health" >/dev/null; then
  echo "실패: $OLD 로 되돌립니다"; git -C "$APP_DIR" reset --hard "$OLD"
  (cd backend && uv sync --frozen); systemctl restart crm; exit 1
fi
```
```ini
# /etc/systemd/system/crm.service
[Service]
User=crm
Group=crm
WorkingDirectory=/opt/crm/backend
ExecStart=/opt/crm/backend/.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 7777 --proxy-headers --forwarded-allow-ips=127.0.0.1
Restart=on-failure
RestartSec=3
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ReadWritePaths=/opt/crm/backend/data
ProtectHome=true
```
- GCP ADC를 서버에서 쓰므로 서비스 계정 자격 증명(`GOOGLE_APPLICATION_CREDENTIALS` 파일 또는 워크로드 아이덴티티)이 `crm` 사용자만 읽도록 `chmod 600` 한다. 서비스 계정에는 `roles/aiplatform.user` 하나만 준다. 개인 gcloud 로그인(`gcloud auth application-default login`)을 서버에 남겨 두지 않는다.
- 설치 스크립트는 고정 버전·체크섬으로 받거나(`uv`는 `pip install uv==x.y.z`, Node는 `apt` + NodeSource 키 고정) 처음 한 번만 실행하는 별도 `infra/bootstrap.sh`로 분리한다.
- 주의: 프로세스 한 개만 쓴다는 전제(S-2)를 `--workers 1` 명시로 코드화한다.

---

### S-9. [P1] 의존성 고정과 공급망 — 작업량 S

**근거**
- `backend/pyproject.toml`은 모두 하한(`fastapi>=0.161.1` 등)이다. `uv.lock`이 있으므로 설치 결과는 고정되지만, 위 `uv sync`(non-frozen)가 이를 무력화할 수 있다. 상한이 없어 `uv lock --upgrade` 한 번에 메이저가 바뀐다.
- `frontend/package.json`은 `^`(캐럿) 범위. `pnpm-lock.yaml`이 고정하며 deploy는 `--frozen-lockfile`을 쓴다(좋음). `typescript ^7.0.2`, `vite ^8.3.5`는 최신 메이저라 문제 시 원인 파악이 어렵다.
- `backend/package.json`은 비어 있는 npm 파일이고 `backend/pnpm-lock.yaml`과 `node_modules`가 남아 있다. 백엔드에는 JS 의존성이 없다면 삭제하는 게 낫다. 불필요한 락 파일은 감사 대상만 늘린다.
- 취약점 스캔·자동 업데이트가 없다. `langchain-*`, `google-genai`는 변경이 잦은 패키지다.
- 폰트·제품 사진을 저장소에 직접 올렸다(`.gitignore` 주석, `backend/assets/fonts/SamsungOne*.ttf`). 라이선스는 사내 저장소라는 가정에 의존한다. 이 저장소를 외부에 공개하거나 제출용으로 복제하면(`docs/submission.md`) 폰트 라이선스 문제가 된다. 공개 전 점검 항목에 넣는다.

**개선안**
- CI에서 `uv sync --frozen`, `pnpm install --frozen-lockfile`만 쓴다. `uv lock --check`로 락 파일 드리프트를 잡는다.
- 한 달에 한 번 Dependabot(`.github/dependabot.yml`, 아래 3절)이 PR을 만들게 하고, CI에서 `pip-audit`(또는 `uv export | pip-audit -r -`)와 `pnpm audit --prod`를 돌린다.
- `backend/package.json`, `backend/pnpm-lock.yaml` 제거.

---

### S-10. [P2] 기타 보안 다듬기 — 작업량 S

| 항목 | 근거 | 내용 |
|---|---|---|
| OpenAPI/Swagger 노출 | `main.py:18` 기본 `docs_url` | 배포에서 `/docs`, `/openapi.json`이 인증 없이 열린다. `FastAPI(docs_url=None, redoc_url=None, openapi_url=None)`를 `settings.env == "prod"`에서만 끈다. |
| 다운로드 ZIP 경로 | `api/runs.py:759-780` | 파일명을 HTML에서 정규식으로 뽑아 `folder / "images" / name`을 연다. 이름은 서버가 만든 `image_url`에서 오므로 지금은 안전하지만, 다른 경로가 생기면 `..`가 통과한다. `name = Path(name).name`을 한 줄 넣는다. |
| 이미지 가져오기 호출 제한 | `api/product_pages.py:52-56` | `import_images`는 `guard.check_generate_rate()`가 없다. 외부 호출이라 분당 제한을 거는 게 일관된다(`import_page`는 `:31`에 있음). |
| 리다이렉트 허용 접미사 | `product_page.py:33` | `.queue-it.net`은 임의 고객 서브도메인을 허용한다. 현재 SSRF 위험은 낮다(응답은 `*.samsung.com` 검사 이후에만 쓰인다). 필요한 정확한 호스트로 좁히면 더 좋다. |
| 세션 만료 시각 | `core/auth.py:52,62` | 순진한(naive) `datetime.now()`를 쓴다. 서버 시간대가 바뀌면 만료가 어긋난다. `datetime.now(UTC)`로 통일한다. |
| `.env` 검증 | `config.py:9-48` | `LLM_PROVIDER=vertex`인데 `GOOGLE_CLOUD_PROJECT`가 비어 있어도 서버가 뜨고 첫 호출에서 실패한다. `model_validator`로 시작 시점에 검증한다(3.5절). |
| 프롬프트 주입 | `steps/product_page.py` | 삼성닷컴 본문이 LLM 입력으로 들어간다. 출력은 구조화 스키마 + 이스케이프 렌더링이라 영향은 "이상한 카피" 수준이다. 현 구조에서는 충분하다고 본다. 출력을 `|safe`로 렌더링하는 변경만 금지 규칙으로 문서화한다. |

---

### S-11. [P1] 테스트·정적 검사·CI가 전혀 없다 — 작업량 M~L

**근거**: `git ls-files | grep -c test` → 0. `pyproject.toml`에 `[tool.ruff]`, `[tool.pytest]`, 타입 검사 설정이 없고, `frontend/package.json`에는 `build`(`tsc --noEmit && vite build`)만 있다. `.github/`는 템플릿 두 개뿐이다. 이번 PR 흐름(`#32 POD 안끼리 Pod 순서가 겹치지 않게 다시 생성`)처럼 규칙 수정이 잦은 코드(`core/state.py`, `steps/pod.py`, `api/runs.py` 782줄)에 회귀 안전망이 없다.

→ 개선안은 3절.

---

### S-12. [P2] 개발자 경험: 한 줄 실행, 환경 변수 검증 — 작업량 S

**근거**: 실행에 터미널 2개와 수동 `cp .env.example .env`가 필요하다(`README.md` "실행" 절). `Makefile`/`justfile`/compose가 없다. `config.py:9`는 `extra="ignore"`라 `.env`의 오타(`IMAGE_PROVIDRE=vertex`)가 조용히 무시된다.

→ 3.4절(Makefile)과 3.5절(설정 검증).

---

## 3. 도입할 툴링 · CI 구성안

### 3.1 백엔드 설정 (`backend/pyproject.toml`에 추가)

```toml
[dependency-groups]
dev = ["pytest>=8", "pytest-asyncio>=0.24", "httpx>=0.27", "ruff>=0.8", "pyright>=1.1.390", "pip-audit>=2.7"]

[tool.ruff]
line-length = 120
target-version = "py311"
[tool.ruff.lint]
select = ["E", "F", "I", "B", "UP", "S", "ASYNC", "SIM"]   # S = bandit (보안)
ignore = ["S101"]                                            # 테스트의 assert 허용
per-file-ignores = { "scripts/*" = ["E402"], "tests/*" = ["S"] }

[tool.pyright]
include = ["app"]
typeCheckingMode = "basic"       # strict는 나중에. 처음엔 basic으로 시작해 에러 0을 유지한다

[tool.pytest.ini_options]
testpaths = ["tests"]
asyncio_mode = "auto"
```

**처음 쓸 테스트 우선순위 (모델 호출 없이 mock/placeholder로 돈다 — 외부 호출 0건)**
1. `tests/test_auth_isolation.py`: 사용자 A의 run을 B가 GET/PATCH/POST하면 404, `/api/files/{A의 run}/...`는 B에게 404(S-1 수정 후). 취약점 회귀 방지의 핵심이다.
2. `tests/test_guard.py`: 분당 한도, 일일 이미지 한도, `usage.json` 손상 시 닫힘(S-2).
3. `tests/test_upload.py`: 크기 초과 413, 가짜 PNG 415, 정상 PNG 통과.
4. `tests/test_product_page_ssrf.py`: `page_url("http://169.254.169.254/")`, `https://evil.com.samsung.com.evil.com/`, `https://samsung.com@evil.com/` 거부. `_get`의 리다이렉트가 허용되지 않은 호스트면 `None`.
5. `tests/test_flow_mock.py`: `LLM_PROVIDER=mock`, `IMAGE_PROVIDER=placeholder`로 run 생성 → pod/copy/image 생성·선택 → `/render` → `/preview`·`/download` 200. 가장 작은 end-to-end 스모크다.
6. `tests/test_render.py`: `product_name="<script>alert(1)</script>"`를 넣어도 `/preview` 결과에 `<script>`가 그대로 없다(S-4의 회귀 방지).

테스트는 임시 디렉터리를 쓰도록 `conftest.py`에서 `DATA_DIR`, `DB_PATH`, `UPLOAD_DIR`을 `tmp_path`로 덮는다. 단, `main.py`가 임포트 시점에 `init_db()`를 실행하므로(`main.py:13-16`) 환경 변수를 설정한 뒤 임포트해야 한다. 장기적으로는 `create_app()` 팩토리로 바꾼다(M).

### 3.2 프론트엔드

```jsonc
// frontend/package.json
"scripts": {
  "dev": "vite", "build": "tsc --noEmit && vite build", "preview": "vite preview",
  "lint": "eslint .", "test": "vitest run", "typecheck": "tsc --noEmit"
},
"devDependencies": { "eslint": "^9", "typescript-eslint": "^8", "eslint-plugin-react-hooks": "^5",
                      "vitest": "^3", "@testing-library/react": "^16", "jsdom": "^25" }
```
```js
// frontend/eslint.config.js
import tseslint from "typescript-eslint";
import hooks from "eslint-plugin-react-hooks";
export default tseslint.config(
  { ignores: ["dist"] },
  ...tseslint.configs.recommended,
  { plugins: { "react-hooks": hooks }, rules: { ...hooks.configs.recommended.rules,
    "no-restricted-syntax": ["error", { selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
      message: "XSS 위험: 사용하지 않는다" }] } },
);
```
vitest는 `api.ts`의 `friendlyError`, `types.ts`의 `isStepComplete`처럼 순수 함수부터 시작한다. 컴포넌트 테스트는 나중에.

### 3.3 GitHub Actions (`.github/workflows/ci.yml`)

외부 LLM 호출 없이 mock 모드로만 돈다. 시크릿은 쓰지 않는다. GCP 인증이 필요한 통합 테스트는 CI에 넣지 않는다(비용·자격 증명 보호).

```yaml
name: CI
on:
  pull_request:
  push:
    branches: [main]

concurrency:
  group: ci-${{ github.ref }}
  cancel-in-progress: true

permissions:
  contents: read

jobs:
  backend:
    runs-on: ubuntu-latest
    defaults: { run: { working-directory: backend } }
    env:
      LLM_PROVIDER: mock
      IMAGE_PROVIDER: placeholder
    steps:
      - uses: actions/checkout@v4
      - uses: astral-sh/setup-uv@v5
        with: { enable-cache: true, cache-dependency-glob: backend/uv.lock }
      - run: uv sync --frozen --group dev
      - run: uv lock --check
      - run: uv run ruff check .
      - run: uv run ruff format --check .
      - run: uv run pyright
      - run: uv run pytest -q
      - run: uv export --frozen --no-dev --no-emit-project | uv run pip-audit -r /dev/stdin --disable-pip
        continue-on-error: true   # 처음엔 경고만. 안정되면 제거

  frontend:
    runs-on: ubuntu-latest
    defaults: { run: { working-directory: frontend } }
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
        with: { version: 9 }
      - uses: actions/setup-node@v4
        with: { node-version: 22, cache: pnpm, cache-dependency-path: frontend/pnpm-lock.yaml }
      - run: pnpm install --frozen-lockfile
      - run: pnpm lint
      - run: pnpm typecheck
      - run: pnpm test
      - run: pnpm build
      - run: pnpm audit --prod --audit-level high
        continue-on-error: true

  secrets:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with: { fetch-depth: 0 }
      - uses: gitleaks/gitleaks-action@v2     # .env·키가 커밋되면 실패
        env: { GITHUB_TOKEN: "${{ secrets.GITHUB_TOKEN }}" }
```

브랜치 보호: `main`에 대해 "Require status checks (backend, frontend)"와 "Require a pull request"를 켠다. 이미 이슈·PR 템플릿과 브랜치 규칙(`type/#이슈번호`)이 있으므로 흐름은 그대로다. PR 템플릿(`.github/pull_request_template.md`)의 "확인한 것"에 `[ ] CI 통과`, `[ ] 사용자 간 접근 영향 확인`을 추가하면 좋다.

`.github/dependabot.yml`
```yaml
version: 2
updates:
  - { package-ecosystem: uv,   directory: /backend,  schedule: { interval: monthly }, open-pull-requests-limit: 3 }
  - { package-ecosystem: npm,  directory: /frontend, schedule: { interval: monthly }, open-pull-requests-limit: 3 }
  - { package-ecosystem: github-actions, directory: /, schedule: { interval: monthly } }
```

### 3.4 한 줄 개발 환경 (`Makefile`, 저장소 루트)

```make
.PHONY: setup dev test lint fmt build
setup:                       ## 처음 한 번
	cd backend && ( [ -f .env ] || cp .env.example .env ) && uv sync --group dev
	cd frontend && pnpm install
dev:                         ## 백엔드 + 프론트 동시에
	@trap 'kill 0' INT TERM; \
	(cd backend && uv run uvicorn app.main:app --reload --port 8000) & \
	(cd frontend && pnpm dev) & wait
user:                        ## make user NAME=a PASS=...
	cd backend && uv run python scripts/add_user.py $(NAME) $(PASS)
test:
	cd backend && uv run pytest -q
	cd frontend && pnpm test
lint:
	cd backend && uv run ruff check . && uv run pyright
	cd frontend && pnpm lint && pnpm typecheck
fmt:
	cd backend && uv run ruff format . && uv run ruff check --fix .
```
`make setup && make dev` 두 줄로 시작한다. Docker는 지금 필요 없다(LXC + systemd가 배포 기준이고 mock 모드는 의존성이 가볍다). compose는 vLLM 보류가 풀리고 배포 환경을 복제해야 할 때 도입한다.

### 3.5 pre-commit과 환경 변수 검증

`.pre-commit-config.yaml`
```yaml
repos:
  - repo: https://github.com/astral-sh/ruff-pre-commit
    rev: v0.8.6
    hooks: [{ id: ruff, args: [--fix] }, { id: ruff-format }]
  - repo: https://github.com/gitleaks/gitleaks
    rev: v8.21.2
    hooks: [{ id: gitleaks }]
  - repo: https://github.com/pre-commit/pre-commit-hooks
    rev: v5.0.0
    hooks: [{ id: check-added-large-files, args: [--maxkb=2048] }, { id: end-of-file-fixer }]
```
(주의: `rev` 값은 도입 시점의 최신 태그로 맞춘다. 폰트·제품 사진은 이미 커밋돼 있어 `check-added-large-files`는 새 파일에만 적용된다.)

`config.py` 시작 검증 (오타·누락을 기동 때 잡는다)
```python
model_config = SettingsConfigDict(env_file=BACKEND_DIR / ".env", extra="forbid")  # 모르는 키는 오류

@model_validator(mode="after")
def _check(self) -> "Settings":
    if "vertex" in (self.llm_provider, self.image_provider) and not self.google_cloud_project:
        raise ValueError("vertex를 쓰려면 GOOGLE_CLOUD_PROJECT가 필요합니다")
    if self.image_provider == "vertex" and self.image_daily_limit <= 0:
        raise ValueError("IMAGE_DAILY_LIMIT은 1 이상이어야 합니다")
    if not 1 <= self.num_options <= 6:
        raise ValueError("NUM_OPTIONS는 1~6")
    return self
```
(`extra="forbid"`는 `.env`에 다른 앱 변수가 섞여 있으면 부팅이 막히므로, 도입 시 `.env`를 한 번 정리한다. 부담스러우면 `extra="ignore"`를 두고 시작 시 모르는 키를 경고 로그로만 낸다.)

---

## 4. 실행 순서

의존 관계: **CI·테스트 틀(1)을 먼저 깔고**, 그 위에서 취약점 수정(2)을 테스트와 함께 넣는 편이 안전하다. 단, S-1·S-2는 시연 전에 가장 급하므로 1과 병행한다.

| 순서 | 작업 | 항목 | 우선순위 | 작업량 | 비고 |
|---|---|---|---|---|---|
| 1 | 사용자 간 파일 격리 + 테스트 | S-1 | P0 | S~M | 수정 후 `test_auth_isolation`으로 고정 |
| 2 | 이미지 한도 "닫힘 실패" + 원자적 쓰기 + GCP 예산 알림 | S-2 | P0 | S~M | GCP 예산 알림 설정은 30분이면 된다 |
| 3 | ruff + pytest 뼈대, 위 테스트 1~6, GitHub Actions `ci.yml`, 브랜치 보호 | S-11, 3.1~3.3 | P1 | M | 이후 모든 변경에 안전망이 생긴다 |
| 4 | `Secure` 쿠키 설정값, 로그인 시도 제한, 토큰 해시, 비밀번호 getpass | S-3 | P1 | S~M | 기존 세션은 한 번 무효가 된다(재로그인 공지) |
| 5 | `/preview` CSP + iframe `sandbox` + 보안 헤더 | S-4 | P1 | S | 수정 화면(FrameCrop) 동작 수동 확인 |
| 6 | 업로드 스트리밍 크기 검사 + Pillow 검증 | S-5 | P1 | S | |
| 7 | 백업 스크립트 + 복구 문서 + 복원 시험 | S-7 | P1 | S | 8번 deploy가 배포 전 백업을 호출한다 |
| 8 | `deploy.sh` 정비 (`|| true` 제거, `--frozen`, 전용 사용자, 롤백, systemd 하드닝) | S-8 | P1 | M | 서버 한 대라 점검 시간대에 한다 |
| 9 | JSON 로그 + 요청 ID + LLM 호출 로그/`llm_calls` 테이블 + `/health` 정리 | S-6 | P1 | M | 호출 로그가 생기면 텍스트 호출 한도도 쉬워진다 |
| 10 | 프론트 ESLint·vitest, `Makefile`, pre-commit, dependabot, `backend/package.json` 정리 | S-9, S-12, 3.2, 3.4, 3.5 | P1~P2 | S~M | |
| 11 | `/docs` 비공개, ZIP 경로 방어, 설정 검증(`extra`/validator), 업로드 정리 스크립트, 이미지 가져오기 한도 | S-10 | P2 | S | 틈날 때 한 번에 |
| 12 | `create_app()` 팩토리화, Alembic 도입, 가드 상태를 DB로 이전(워커 N개 대비) | S-2 후속, `db.py:166` | P2 | L | 사용자 수·프로세스 수가 늘어날 때 |

**시연 전 최소 세트**: 1, 2, 4(쿠키·시도 제한만), 7. 이 네 개는 합쳐서 하루 안에 끝낼 수 있다.
**"완성도" 세트**: 3 → 9 → 8 → 10. CI와 테스트가 먼저 있어야 나머지 변경을 겁 없이 한다.

### 변경하지 않아도 되는 것 (확인 결과)
- CORS 설정: 같은 출처 구조라 추가하면 오히려 위험이 늘어난다. 지금처럼 둔다.
- SSRF 방어 코드: 적절하다. 테스트(3.1의 4번)만 추가해 회귀를 막는다.
- 외부 LLM 키 관리: 키가 없고 ADC만 쓰므로 키 보관 문제가 없다. 대신 서버의 ADC 자격 증명 파일 권한과 서비스 계정 최소 권한(S-8)이 그 자리를 대신하는 보안 경계다.
