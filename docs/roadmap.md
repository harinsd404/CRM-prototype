# v2 로드맵

v1(`CRM-prototype`)을 `ptk-crm-studio`로 이름을 바꾸고 같은 레포에서 v2로 올린다.
작업 단위는 GitHub 이슈이고, 이 문서는 순서와 방향만 적는다. 각 항목의 근거·코드 위치는 [2026-12 코드 리뷰](archive/review-2026-12/README.md)에 있다.

## 1. 끝난 것 (v1 다듬기)

| 분야 | 이슈 |
|---|---|
| 안전·버그 | #34 한글 줄바꿈·빈 스펙 문구, #35 생성 파일 소유자 검사, #36 이미지 한도, #37 생성 중 앞 단계 잠금, #38 재시도·취소, #39 카피 검사 버그, #41 늦은 응답 덮어쓰기, #47 작업 잠금 통합 + 낙관적 잠금 |
| 안전망 | #43 pytest, #44 프론트 린트·테스트, #45 CI, #46 eval |
| 결과물 품질 | #32 Pod 순서 중복, #58 어미 배열·헤드카피 유형 코드 검사, #60 스펙 밖 주장 판정 |
| 화면 | #1 최종 화면 편집, #5–#17 사용성 개선, #42·#79 대비 색, #54 카피 비교표, #56 진행 타임라인·완성 요약 |
| 운영 | #63 iframe sandbox·CSP, #65 백업·deploy.sh 정비 |

## 2. v2에서 할 것

### 1단계 — 백엔드 정리 (프론트 이전의 바탕)
- #49 `runs.py` 분리와 LLM 호출 통합 — 끝남. 전이 규칙·작업·시안 수정·템플릿 저장을 `app/runs/`로, 텍스트 호출을 `LLMClient` 하나로 모았다
- #50 단계별 Option 타입 → OpenAPI 스키마가 정확해야 Orval이 쓸 만한 코드를 만든다
- #48 이미지 전체 생성을 서버 작업으로 옮기고 SSE로 진행 전달

### 2단계 — 프론트 Next.js + FSD 이전 (#94)

#94에서 화면 전체를 `web/`으로 옮기고 `frontend/`를 지웠다. 함께 한 것: #50 단계별 Option 타입과 Orval 생성, #51 TanStack Query(라우팅은 App Router), #48 중 이미지 전체 생성을 서버 작업 하나로(SSE는 남음), #52 중 `shared/ui` Button·확인창·토스트. 남은 것: #53 분할 화면·단계별 경로, #55, SSE, 디자인 토큰 정리.

같은 레포에 `web/`으로 새 앱을 만들고, 기능이 다 맞춰지면 `frontend/`를 지운다. 구조는 [architecture.md](architecture.md) 2·3절.

- **스택**: Next.js(App Router, Node 서버 `standalone`) · TypeScript · Tailwind CSS v4 · TanStack Query · axios · Orval · Vitest
- **배포**: Next.js를 `crm-web` 서비스(:7777, Cloudflare가 보던 포트)로 띄운다. `/park/api`는 rewrite로 FastAPI(`127.0.0.1:8000`)에 넘긴다. `deploy.sh`가 `next build`와 두 서비스 등록을 한다
- 옮기면서 함께 끝내는 이슈
  - #50 OpenAPI 타입 생성 (Orval)
  - #51 TanStack Query (+ 파일 기반 라우팅이 React Router를 대신함)
  - #52 디자인 토큰과 공통 컴포넌트 (`shared/ui`)
  - #53 작업 화면 개편: 분할 화면(병렬 라우트 `@preview`), 진행 타임라인
  - #55 카피 수정 경로 하나로 통일
- 옮기는 순서
  1. 뼈대: `shared/api`(Orval·axios), `app/providers`, basePath·rewrite, `proxy.ts` 로그인
  2. `entities`(run·pod·copy·image) → 실행 목록 → 단계 화면(`widgets/step-panel` + 단계별 features)
  3. 최종 화면·편집기 → 템플릿·제품 규칙·피드백
  4. 배포 전환, `frontend/` 삭제

### 3단계 — 결과물 품질 (eval로 비교하며)
- #57 카피·레이아웃 규칙 검사 강화
- #59 ③ 제품 모양 판정 개선과 스타일 앵커
- #61 피드백 루프: 사람이 고친 결과를 다음 생성에 반영

### 4단계 — 운영
- #62 로그인 강화(시도 제한, `Secure` 쿠키, 세션 토큰 해시)
- #64 구조화 로그·요청 ID·비용 집계
- 오래 걸리는 나머지 요청(페이지 가져오기, 제품 규칙 생성, 개선안)도 백그라운드 작업으로 (Cloudflare 524)

## 3. 정리할 이슈

- #2 디자인 토큰·폰트 수정(시안 템플릿 `crm.html.j2`의 값을 제품별로)과 #3 레이아웃 만들기(옵션 조합형)는 결과물 쪽 기능이라 화면 쪽 #52·#53과 따로 둔다.
