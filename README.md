# PTK CRM Studio

PTKOREA 협력 프로젝트 **글로벌 AI 마케팅 Asset 제작/검수 플랫폼 (Div2)**.
삼성 제품 CRM 시안을 **AI가 단계마다 3개 안으로 만들고, 사람이 골라(고쳐서) 다음 단계로 넘기는** 사람 검수형 도구다.

```
입력 (링크 하나로 자동 채우기 가능)
 → ① Pod 순서·레이아웃 3안 → ② 카피 3안 → ③ Pod별 이미지 3안 → ④ HTML 조립·ZIP
      사람이 고름              사람이 고름        Pod마다 고름         최종 화면에서 바로 편집
```

## 주요 기능

- **링크 하나로 입력 채우기**: 삼성닷컴 제품 주소를 넣으면 제품 정보·스펙·구매 페이지를 읽어 입력 폼과 제품 사진을 채운다
- **필요한 부분만 다시 만들기**: 고를 Pod만 카피 수정, 이미지 한 장만 수정. 앞 단계를 고쳐도 뒤 단계 결과는 남고 영향받은 곳만 표시된다
- **최종 화면에서 바로 편집**: 완성된 시안에서 글자·이미지 자르기를 고치면 각 단계 선택에도 반영된다
- **코드가 하는 규칙 검사**: 글자 수(헤드 20자·바디 110자) 자동 보정, 스펙 근거 대조, 레이아웃 규칙
- **쓸수록 좋아지는 제품 규칙**: 공유 템플릿, 피드백 → AI 개선안 → 승인하면 새 버전, 되돌리기
- **운영 안정성**: 백그라운드 생성, 재시도·모델 자동 전환, 사용량 상한, 되돌리기, 새로고침해도 진행 유지

AI는 회사 GCP의 **Vertex AI Gemini**만 쓴다 (외부 LLM API 사용 불가 정책).

## 기술 스택

| 구분 | 스택 |
|---|---|
| 프론트 (`web/`) | Next.js 16 (App Router) · TypeScript · Tailwind CSS v4 · TanStack Query · axios · Orval · Vitest, 구조는 FSD |
| 백엔드 | FastAPI · uv · LangChain · Jinja2 · SQLite |
| AI | Vertex AI Gemini (텍스트 `gemini-3.5-flash`, 이미지 `gemini-3.1-flash-image`) |
| 운영 | Proxmox LXC · systemd · Cloudflare · GitHub Actions |

v1 프론트(React + Vite)는 #94에서 `web/`으로 옮겼다. 구조와 선택 이유는 [docs/architecture.md](docs/architecture.md).

## 빠른 시작 (모델 없이)

```bash
# 백엔드 (http://localhost:8000/docs)
cd backend
cp .env.example .env      # 처음 한 번 (LLM_PROVIDER=mock, IMAGE_PROVIDER=placeholder)
uv run python scripts/add_user.py <아이디>   # 로그인 계정 (비밀번호는 10자 이상, 입력할 때 묻는다)
uv run uvicorn app.main:app --reload

# 프론트 (http://localhost:3000)
cd web
pnpm install
pnpm dev
```

실제 생성(Vertex AI), 서버 배포, 설정 값은 [docs/setup.md](docs/setup.md).

## 문서

| 문서 | 내용 |
|---|---|
| [docs/setup.md](docs/setup.md) | 실행·배포 설명서: 설치, 실제 생성 설정, 서버 배포·운영, 문제 해결 |
| [docs/architecture.md](docs/architecture.md) | 설계 원칙, 시스템 구성, 프론트 FSD 구조, 기술 스택과 선택 이유, 운영하며 고친 것 |
| [docs/flow.md](docs/flow.md) | 흐름도: 단계, 사람이 고르는 지점, 시스템 구성, AI 호출 상세 |
| [docs/data-format.md](docs/data-format.md) | 데이터 형식 정의서: 입력, 단계별 출력, 선택·수정 API |
| [docs/roadmap.md](docs/roadmap.md) | v2 로드맵: 끝난 것, 남은 이슈, Next.js 이전 계획 |
| [docs/demo.md](docs/demo.md) | 시연 영상 순서 |
| [backend/eval/README.md](backend/eval/README.md) | 골든 입력으로 결과물 품질 비교 |
| [docs/archive/](docs/archive/) | v1 계획서·제출 문서, 2026-12 코드 리뷰 원문 |

## 프롬프트

| 파일 | 단계 |
|---|---|
| `backend/app/prompts/pod.md` | ① Pod 순서·레이아웃 |
| `backend/app/prompts/copy.md` (+ `copy_*.md`) | ② 카피, 줄이기·수정 |
| `backend/app/prompts/image_brief.md` | ③ Pod별 이미지 연출안 |
| `backend/app/prompts/image_model.md` | 이미지 모델 프롬프트 골격 |
| `backend/app/prompts/product_page.md` | 삼성닷컴 페이지 → 입력 데이터 정리 |
| `backend/app/prompts/profile.md`, `improve.md` | 제품 규칙 만들기, 피드백 개선안 |
| `backend/app/templates/crm.html.j2` | ④ HTML 조립 (LLM 사용 안 함) |
| `backend/app/prompts/original/` | 1~8주차 원본 P1·P2·P3 보관 |

`## system` / `## human` 아래가 각각 시스템·사용자 메시지, `{input_data}` 같은 중괄호는 변수다. 중괄호 글자는 `{{ }}`로 쓴다.
