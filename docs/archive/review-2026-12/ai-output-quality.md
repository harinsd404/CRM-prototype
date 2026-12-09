# AI 생성 파이프라인·최종 결과물 품질 개선안

> 범위: ① Pod 순서·레이아웃 → ② 카피 → ③ 연출안 + 이미지 → ④ Jinja2 조립, 그리고 피드백 → 제품 프로필 개선 루프.
> 근거: `backend/app/**` 코드, `prompts/original/` P1~P3 원본, 로컬 `data/app.db`에 남은 실제 실행 5건(Galaxy Z Fold·Watch9·Watch Ultra 2·Buds4 Pro·냉장고 RS84…)을 **현재 검사 코드로 다시 채점**한 결과.
> 제약: 텍스트·이미지 모두 회사 GCP의 Vertex AI Gemini만 쓴다(로컬 OpenAI 호환 경로 포함). 아래 제안도 이 안에서만 한다.

---

## 1. 한 줄 요약과 현재 진단

**한 줄 요약**: 구조("생성은 AI, 조립은 결정적 로직", 안별 방향, 코드 검사)는 맞게 잡혀 있지만, **코드 검사가 모델의 자기 신고(헤드카피 유형·어미 배열)를 그대로 믿고**, **레이아웃 다양성·이미지 제품 충실도는 사실상 검사되지 않으며**, **사람 피드백이 다음 생성을 좋게 만드는지 확인할 평가(eval) 체계가 없다.** 이 세 가지를 메우는 것이 결과물 품질을 가장 크게 올린다.

### 1.1 실측 재채점 (로컬 DB 실행 5건, 현재 코드 기준)

| 항목 | 결과 | 의미 |
|---|---|---|
| ① 안 3개의 레이아웃 배열 | 15안 중 **11안이 `L3-L1-L5-L2-L4`**, 실행 5건 중 4건은 3안 중 2안 이상이 같은 배열 | 모델이 레이아웃을 사실상 한 가지로 수렴. "N안 중 고르기"의 의미가 약해짐 |
| ① Pod 순서 중복 | 5건 중 3건에서 3안 중 2안이 같은 순서 (`81fbd9f` 이전 실행 포함) | 중복 재생성 수정은 들어갔지만 레이아웃은 대상 아님 |
| ② 실제 어미 배열 중복 | 카피 12안 중 **8안**에서 Pod끼리 실제 문장 어미 배열이 겹침 | P1 Writing Rule 5 위반인데 경고 0건 (검사 코드 없음) |
| ② 자기 신고 `ending_order` | "드립니다→죠", "마세요→지원합니다→스펙이죠", "보시죠→합니다→갖췄습니다" 등 규칙 밖 값 다수 | 규칙의 세 어미(~습니다/~죠/~해 보세요)를 모델이 지키지 않아도 통과 |
| ② 자기 신고 `headline_type` | "±0.5℃ 정온 냉장 기술"을 (b) 단문 선언, "조용해지는 순간, 5단계 ANC"(쉼표 연결)을 (d)로 신고 | 유형 분포 검사(`check_copy`)가 잘못된 라벨 위에서 통과 |
| ② 스펙 밖 주장 | "수중에서도 지도를 또렷하게 확인", "날씨나 경로를 바로 확인"(Watch Ultra), "웨어 OS 7"(공식 표기 Wear OS 음역) | 정규식 목록(`_CLAIMS`)에 없는 유형은 못 잡음. LLM 근거 판정 필요 |
| ③ 제품 모양 판정 `product_mismatch` | 이미지 56안 중 **0건** 경고 | 판정기가 관대하게 설계돼(아래 P1-6) 사실상 동작 안 함 |
| ③ 생성 이미지 해상도 | 1344×768, 1184×864 등 **1K급** | L2·L3는 1440px 풀블리드로 확대 표시 → 고해상도 화면에서 흐림 |
| ③ 스타일 앵커 | `assets/product/style_anchor.*` **없음** | P2의 첨부 ②가 한 번도 쓰이지 않음. Pod 간 톤 일관성 장치 없음 |

> 경고는 생성 시점에 저장되므로(`base.py:152-154`) 예전 실행의 경고는 지금 검사와 다르다. 위 표는 저장된 내용을 지금 코드(`check_copy`)와 별도 스크립트로 다시 센 값이다. 이 "저장된 실행을 현재 검사기로 재채점"하는 작업 자체가 3장 eval 체계의 출발점이다.

### 1.2 파이프라인별 진단

| 단계 | 잘 된 점 | 핵심 빈틈 |
|---|---|---|
| ① Pod | 방향 3개 병렬, 순서 중복 재생성(`pod.py:101-113`), Pod 수 비례 규칙(`domain.py:46-54`) | 레이아웃 배열 수렴, 병렬 호출이라 첫 시도는 서로의 결과를 못 봄, `reason`의 "타겟 정의에 있는 표현만" 미검사 |
| ② 카피 | 과장 표현 보정 → 길이 보정 순서, 수치·조건 보존 검사(`copy.py:181-187`), 팩트체크 원문 대조 | 자기 신고 라벨을 믿음, 어미·첫 문장·명사형 목적어·타겟 어휘·영문 음역 미검사, 소수점에서 문장이 쪼개짐 |
| ③ 이미지 | 상태별 참조 사진+캡션, 레이아웃→화면비·Safe Zone 코드 고정, 무드별 장면 가이드 | `[제품 컬러]` 자리표시가 치환 안 됨, 스타일 앵커 없음, 제품 판정기 관대·온도 0.9, 글자·띠·여러 대 검사 없음, 시드·모델 미기록 |
| ④ HTML | P3 토큰을 결정적으로 옮김, ZIP 상대 경로 변환 | 한국어 줄바꿈(`word-break`) 미설정, 다크모드/이메일 클라이언트 미대응, alt 문구가 정보 없음 |
| 피드백 | 다시 생성·수정 요청 문장도 피드백으로 수집(`runs.py:60-64`), 개선안은 사람 승인 | 사람이 **직접 고친 카피·고른 안** 같은 가장 강한 신호를 버림, 승인 전 회귀 검증 없음 |

---

## 2. 문제 목록

우선순위: **P0** 결과물이 망가짐 · **P1** 품질을 크게 올림 · **P2** 다듬기. 작업량: **S**(반나절 이하) · **M**(1~2일) · **L**(3일 이상).

### 요약표

| # | 우선 | 문제 | 작업 |
|---|---|---|---|
| P0-1 | P0 | 스펙이 빈 Pod의 "(입력 데이터 없음)"이 최종 시안에 그대로 실릴 수 있음 | S |
| P0-2 | P0 | 한국어 헤드카피가 L4·L5에서 음절 중간에 줄바꿈됨 (`word-break` 없음) | S |
| P1-1 | P1 | 헤드카피 유형·어미 배열을 모델의 자기 신고로만 검사 | M |
| P1-2 | P1 | 문장 분리 정규식이 소수점(19.8%, 0.5℃)에서 문장을 자름 | S |
| P1-3 | P1 | P1 규칙 중 코드 검사가 없는 것(첫 문장, 명사형 목적어, 타겟 어휘, 영문·음역, 문장 수) | M |
| P1-4 | P1 | 스펙 근거 검사가 정규식 목록 밖의 주장을 못 잡음 → LLM 근거 판정 | M |
| P1-5 | P1 | ① 레이아웃 배열이 한 가지로 수렴 | S~M |
| P1-6 | P1 | 제품 모양 판정기가 관대·고온도·단일 참조라 0/56 | M |
| P1-7 | P1 | `[제품 컬러]`·`[화면 콘텐츠]` 자리표시가 이미지 프롬프트에서 치환되지 않음 | S |
| P1-8 | P1 | Pod 간 이미지 톤 일관성 장치 없음 (스타일 앵커 파일 부재) | M |
| P1-9 | P1 | 생성 이미지에 글자·띠·여러 대가 나와도 코드가 모름 | S~M |
| P1-10 | P1 | 피드백 루프가 결과를 실제로 개선하는지 확인 불가, 강한 신호(직접 수정) 미수집 | M~L |
| P1-11 | P1 | 카피 프롬프트에 좋은 예시(few-shot)가 없음 | S |
| P1-12 | P1 | 문서가 실제로 없는 검사(어미 배열 중복·1순위 중복)를 있다고 적음 | S |
| P2-1 | P2 | 이미지 해상도 1K → 1440px 풀블리드에서 흐림 | S |
| P2-2 | P2 | 시드·실제 사용 모델·프롬프트 버전이 안에 기록되지 않음 (재현 불가) | S |
| P2-3 | P2 | 보정 호출이 순차·다단계라 느림 (카피 1안당 최대 6호출) | M |
| P2-4 | P2 | 온도·생각 수준이 단계 구분 없이 하나 | S |
| P2-5 | P2 | 참조 사진을 원본 해상도 PNG로 매번 전송 | S |
| P2-6 | P2 | HTML 접근성·다크모드·폰트 대체·이메일 호환 | M |
| P2-7 | P2 | 입력 검증 부족 (오타 제품명, 모델 코드를 제품명으로) | S |

---

### P0-1. 스펙이 빈 Pod의 "(입력 데이터 없음)"이 최종 시안에 실릴 수 있다 — P0 · S

**근거**
- `core/state.py:141` — 빈 스펙을 `'(입력 데이터 없음)'`으로 바꿔 모든 프롬프트에 넣는다.
- `core/state.py:111-112` — 스펙이 **하나라도** 있으면 통과한다. 즉 5개 중 1개만 채워도 실행이 만들어진다.
- `prompts/copy.md:20` — "입력 데이터에 근거가 없는 항목은 창작하지 않고 '(입력 데이터 없음)'으로 표기합니다." (P1 Output Rule 3을 그대로 옮김)
- `steps/copy.py:274-306` `check_copy`, `core/render.py:28-29` — 이 문구를 걸러내지 않고 헤드·바디에 그대로 넣는다.

**왜 문제인가**: 원본 P1은 마크다운 기획서라 "(입력 데이터 없음)" 표기가 맞았지만, 지금은 카피가 곧바로 HTML h2/p가 된다. 스펙 없는 Pod에서 모델이 규칙을 지키면 **최종 CRM 헤드카피에 "(입력 데이터 없음)"이 찍힌다.** 지키지 않으면 근거 없는 카피를 지어낸다. 어느 쪽이든 결과물이 망가진다.

**개선안**
1. 입력 단계에서 막는다: 스펙이 빈 Pod는 ① 이전에 경고하고 Pod 목록에서 빼거나 입력을 요구한다.
   ```python
   # core/state.py _check_pods
   if empty := [p.name for p in self.pods if not p.spec.strip()]:
       raise ValueError(f"스펙이 비어 있는 Pod: {', '.join(empty)} — 스펙을 넣거나 Pod를 빼 주세요.")
   ```
   (Pod를 빼는 쪽이 싫다면 최소한 `check_copy`에 아래 검사를 넣는다.)
2. `check_copy`에 출력 금지 문구 검사를 넣는다.
   ```python
   _PLACEHOLDER = re.compile(r"입력 데이터 없음|\(없음\)|TBD|\{.*?\}")
   if _PLACEHOLDER.search(f"{p.headline} {p.body}"):
       warnings.append(f"[{p.pod}] 자리표시 문구가 카피에 들어 있습니다")
   ```
3. `copy.md:20`은 "근거가 없으면 그 내용은 쓰지 않는다"로 바꾼다. 기획서 표기 규칙을 카피 규칙에 남기지 않는다.

---

### P0-2. 한국어 헤드카피가 음절 중간에서 줄바꿈된다 — P0 · S

**근거**: `templates/crm.html.j2:26`(`.headline` 48px), `:58-59`(L5 텍스트 칸 `flex:0 1 47%`), `:16-27` 어디에도 `word-break`가 없다.

**왜 문제인가**: L5 텍스트 칸은 (1392 − 72) × 0.47 ≈ **620px**이다. 48px 한글은 한 줄에 약 12~13자라 20자 헤드카피는 반드시 두 줄이 된다. 브라우저 기본값(`word-break: normal`)은 한글을 **음절 단위로 아무 데서나** 끊으므로 "가볍게 터치하면, 도어가 자동으/로" 같은 줄바꿈이 생긴다. L4 카드, L1 중앙 정렬 본문도 같다. 최종 시안의 가장 눈에 띄는 요소가 깨진다.

**개선안** (P3 토큰은 그대로 두고 줄바꿈 규칙만 추가):
```css
.headline, .body, .eyebrow { word-break: keep-all; overflow-wrap: anywhere; }
.headline { text-wrap: balance; }   /* 지원 브라우저에서 두 줄 길이를 맞춤 */
.body { text-wrap: pretty; }
```
추가로 `check_copy`에서 **레이아웃별 줄 수 예측** 경고를 낸다: L5·L4에서 헤드카피가 12자를 넘으면 "두 줄로 표시됩니다"(P1 규칙의 "1줄"과 충돌을 사람에게 보여 줌). 레이아웃별 최대 글자 수를 `domain.py`에 둔다.
```python
HEADLINE_ONE_LINE = {"L1": 28, "L2": 28, "L3": 28, "L4": 26, "L5": 12}  # 48px 기준 대략값, 렌더 측정으로 보정
```

---

### P1-1. 헤드카피 유형·어미 배열을 모델의 자기 신고로만 검사한다 — P1 · M

**근거**
- `steps/copy.py:300-305` — 유형 분포를 `p.headline_type`(모델이 적은 값)으로만 센다.
- `steps/copy.py:30` `ending_order` — 어디서도 검사하지 않는다 (`grep ending_order` 결과 프롬프트 변수와 줄이기 입력에만 쓰임).
- 실측: 카피 12안 중 8안에서 실제 어미 배열이 Pod끼리 겹쳤고, 신고값 대부분이 세 어미 밖의 값이었다. "±0.5℃ 정온 냉장 기술"이 (b)로 신고됐다.

**왜 문제인가**: P1 [7] 자가 점검을 코드로 옮긴 핵심 이유가 "모델 자기 점검을 믿을 수 없어서"인데, 정작 입력값이 모델의 자기 점검이다. 결과적으로 **문장 구조 다양성 규칙(P1 Writing Rule 3·5)이 실질적으로 검사되지 않는다.** 실제 결과물에서 5개 Pod가 모두 "…해 보세요. …합니다. …죠." 같은 리듬으로 읽히는 원인이다.

**개선안**: 라벨을 **코드가 본문에서 다시 계산**하고, 신고값과 다르면 계산값을 쓴다.
```python
# steps/copy.py  (split_sentences는 P1-2의 소수점 안전 분리기)
def ending_class(sentence: str) -> str:
    s = sentence.strip().rstrip(".?!")
    if re.search(r"(보세요|보시죠|보십시오)$", s): return "보세요"
    if s.endswith("죠"): return "죠"
    if s.endswith("니다"): return "습니다"
    return "기타"

def actual_ending_order(body: str) -> tuple[str, ...]:
    return tuple(ending_class(s) for s in split_sentences(body))

def headline_type_of(h: str, spec_numbers: set[str]) -> str:
    if re.search(r",|，", h):
        # (e) 대비: 쉼표 양쪽이 같은 어미/대칭 구조 ("작게 접고, 크게 펼칩니다")
        left, right = re.split(r",|，", h, 1)
        return "e" if re.search(r"(고|게)$", left.strip()) and len(left) <= len(right) + 3 else "a"
    if re.match(r"^[\d±~.,]+", h): return "c"
    if re.search(r"(다|요|죠|세요)$", h): return "b"
    return "d"   # 명사로 끝남
```
검사 추가:
```python
orders = [actual_ending_order(p.body) for p in copy.pods]
if any(o.count("기타") for o in orders):
    warnings.append("세 어미(~습니다/~죠/~해 보세요) 밖의 종결이 있습니다: ...")
if len(set(orders)) < len(orders):
    warnings.append("Pod끼리 어미 배열이 겹칩니다: ...")
if any(a == b == c for o in orders for a, b, c in zip(o, o[1:], o[2:])):
    warnings.append("같은 어미가 3문장 연속입니다")
```
- `headline_type`은 계산값과 신고값이 다르면 계산값으로 덮어쓰고(`postprocess`는 이미 content를 고칠 수 있다, `base.py:83-86`), 분포 검사를 계산값으로 한다. 판정이 애매한 (a)/(e)는 eval의 LLM 심사(3장)에서 정확도를 측정해 규칙을 보정한다.
- 위반이 생기면 지금의 `polish_copy`(`copy.py:255-258`)에 "어미 배열만 바꾸기" 보정을 한 단계 더 둔다(아래 P2-3의 통합 보정 호출에 포함).

---

### P1-2. 문장 분리가 소수점에서 끊긴다 — P1 · S

**근거**: `steps/copy.py:127` `_SENTENCE = re.compile(r"[^.?!]+[.?!]?")`, `:177-178` `re.split(r"[.?!]\s*", ...)`.

**왜 문제인가**: 실제 카피에 "19.8% 더 커진 우퍼", "38.5mm 대화면", "±0.5℃", "One UI 8.5"가 나온다. 이 정규식은 "…크기가 19." / "8% 더 커진…"으로 자른다. 영향:
- `missing_conditions`(`:146-157`)가 수치를 **잘린 문장 범위**에서 찾아 조건 누락을 오탐·미탐한다 ("19"를 독립 수치로 봄).
- `_keeps_facts`(`:181-187`)의 문장 수 비교가 부풀어 줄이기 결과의 문장 수 보존 검사가 무력화된다.
- P1-1의 어미 검사도 같은 분리기를 쓰면 틀린다.

**개선안**: 숫자 사이의 마침표는 문장 끝이 아니다.
```python
# 마침표·물음표·느낌표 뒤에 숫자가 오면(19.8, 8.5) 문장 끝이 아니다
_SENT_END = re.compile(r"[.?!](?!\d)")

def split_sentences(text: str) -> list[str]:
    parts, start = [], 0
    for m in _SENT_END.finditer(text):
        parts.append(text[start : m.end()].strip()); start = m.end()
    parts.append(text[start:].strip())
    return [p for p in parts if p]
```
`_SENTENCE.findall`과 `_sentences`를 모두 `split_sentences`로 바꾸고, "19.8%", "One UI 8.5", "±0.5℃"를 넣은 단위 테스트를 둔다.

---

### P1-3. P1 규칙 중 코드 검사가 없는 항목 — P1 · M

`docs/plan.md:130`은 "바디 첫 문장 구조, 타겟 유형별 금지 어휘, 명사형 목적어는 모델과 사람에 맡긴다"고 적었다. 실측 결과 이 항목들이 실제로 어겨지고 있고, 대부분 정규식으로 충분히 잡힌다.

| P1 규칙 (`original/p1_pod_copy.md`) | 현재 | 검사 방법 |
|---|---|---|
| Writing 1: 바디 2~3문장 | 없음 | `2 <= len(split_sentences(body)) <= 3` |
| Writing 4: 첫 문장이 모두 "~할 때/~시/~중"으로 시작하지 않음, 최소 2개는 기능명·수치로 시작 | 없음 | 첫 문장 앞 15자 안에 `(할|볼|들|쓸|일) 때|시에?|중에?` → 장면형. 첫 어절이 수치(`^\d`) 또는 스펙의 기능명(스펙을 쉼표로 나눈 토큰과 앞부분 일치) → 사실형. 사실형 < `min_fact_first`면 경고 (`copy_rule_vars`의 값 재사용, `copy.py:322`) |
| Writing 6: 명사형 스펙을 목적어로 ("펼쳐짐을") | 없음 | `re.search(r"[가-힣]+(짐|됨|함|음|기)(을|를)\s", body)` → 스펙에 같은 명사형이 있으면 경고 |
| Writing 7: 콘텐츠 소비형 ↔ 비즈니스형 금지 어휘 | 없음 | 아래 참고 |
| Writing 8: 이모지·불필요한 영문·공식 표기 음역 | 없음 | 이모지 `[\U0001F300-\U0001FAFF☀-➿]`, 카피의 라틴 문자 토큰이 스펙/`copy_terms`에 없으면 경고, 음역 사전으로 "웨어 OS"·"구글 제미니" 검출 |
| Order 3 / Pod `reason`: "타겟 정의에 있는 표현만" | 없음 | `reason`의 명사 토큰 중 페르소나·스펙에 없는 비율이 높으면 경고(약한 신호이므로 eval 지표로만) |

**타겟 유형 어휘(Rule 7)**: 페르소나는 자유 문장이라 유형을 코드가 알 수 없다. ① 단계 `PodOption`에 유형 필드를 추가해 모델이 한 번 분류하게 하고, 사람이 ① 선택 때 확인하게 한다.
```python
class PodOption(BaseModel):
    target_summary: str
    target_type: Literal["콘텐츠 소비형", "비즈니스형", "기타"] = Field(description="P1 Writing Rule 7 판정용")
    ...
_BANNED_BY_TYPE = {
    "콘텐츠 소비형": ("작업", "업무", "생산성", "멀티태스킹"),
    "비즈니스형": ("몰입", "덕질", "정주행"),
}
```

**공식 표기 음역(Rule 8)**: 실측 "웨어 OS 7"(스펙: Wear OS). 프로필에 음역 금지 사전을 두고 `copy_terms`에서 자동 생성한다.
```python
# core/profile.py ProductProfile
copy_term_aliases: dict[str, list[str]] = Field(default={}, description='{"Wear OS": ["웨어 OS", "웨어OS"]}')
```
`profile.md`에 "copy_terms의 영문 표기마다 흔한 한글 음역을 함께 적는다" 한 줄을 추가하면 새 제품에도 채워진다.

---

### P1-4. 스펙 근거 검사가 정규식 목록 밖의 주장을 못 잡는다 → LLM 근거 판정 — P1 · M

**근거**
- `steps/copy.py:78-106` `_CLAIMS` — 과장 어휘 목록. 목록에 없는 **기능 주장**은 통과한다.
- `steps/copy.py:288-290` — 팩트체크는 "모델이 적은 `source`가 원문에 있는가"만 본다. 모델이 근거 목록에 적지 않은 주장은 검사 대상이 아니다(`plan.md:131`도 인정).
- 실측(Watch Ultra 2, HOT): "수중에서도 지도를 또렷하게 확인해 보세요", "터치 없이 날씨나 경로를 바로 확인" — 스펙에 지도·경로 기능이 없다(`copy.md:26` Rule 8 위반). "IP57 … 안심하고 사용합니다", "충전 걱정을 덜어드립니다" 계열도 문맥에 따라 빠져나간다.

**왜 문제인가**: 삼성 CRM에서 스펙 밖 주장은 법무·브랜드 리스크다. 지금 구조는 "아는 과장 어휘"만 막고 "지어낸 기능"은 막지 못한다.

**개선안**: 카피 한 안이 만들어진 뒤 **주장 분해 → 근거 판정**을 한 번의 구조화 호출로 한다(Vertex, 생성 모델과 같은 flash로 충분. 판정은 온도 0).
```python
class Claim(BaseModel):
    pod: str
    text: str = Field(description="카피 속 사실 주장 하나 (기능·수치·효과·비교)")
    verdict: Literal["supported", "partially", "unsupported"]
    evidence: str = Field(description="이 Pod 스펙의 원문 구절 그대로. 없으면 빈 문자열")
    note: str = Field(description="partially/unsupported면 이유 한 줄")

class GroundingReport(BaseModel):
    claims: list[Claim]
```
`prompts/copy_grounding.md` (새 파일, 요지):
```
## system
당신은 삼성전자 광고 심의 담당자입니다. 카피의 사실 주장을 하나씩 나누고, 그 Pod의 스펙만 근거로 판정합니다.
- 장소·상황(타겟 장면)은 주장이 아닙니다. 그 장면에서 '기능이 무엇을 한다'는 부분만 주장입니다.
- supported: 스펙 문장이 같은 내용을 말함 / partially: 조건·대상이 빠지거나 정도가 커짐 / unsupported: 스펙에 없음
- evidence는 스펙 원문을 글자 그대로 옮깁니다 (코드가 대조합니다).
예) 스펙 "최대 5,000니트, 38.5mm" / 카피 "수중에서도 지도를 또렷하게 확인" → "지도를 확인": unsupported (지도 기능 없음)
## human
[Pod별 스펙]
{specs}
[카피]
{copy}
```
- `unsupported`는 지금의 `copy_tone_down`(`copy.py:214-252`) 입력 "고칠 것"에 합쳐 자동 보정하고, 남으면 경고로 띄운다. `evidence`는 원문 포함 여부를 코드가 다시 대조한다(판정 자체의 환각 방지).
- 비용: 안당 1호출 추가(약 2~3초, low thinking). 3안 병렬이라 체감 지연은 1호출분이다. 이 판정기는 3장 eval의 "근거 정확도" 지표에도 그대로 쓴다.

---

### P1-5. ① 레이아웃 배열이 한 가지로 수렴한다 — P1 · S~M

**근거**
- 실측: 15안 중 11안이 `L3-L1-L5-L2-L4`. `docs/data-format.md:193`의 예시도 같은 배열이다.
- `steps/pod.py:58-62` `avoid_orders_text` — Pod 순서만 피하게 하고 레이아웃은 알려 주지 않는다.
- `steps/pod.py:101-113` — 3안이 **병렬로 동시에** 시작해 첫 시도에서 `taken`이 비어 있다. 다른 안의 결과는 "겹친 뒤 재시도"에서만 쓰인다.
- `prompts/pod.md:28-32` — L1~L5를 번호 순으로 나열해, 모델이 "L3를 맨 앞에 두고 나머지를 교차"하는 한 가지 해법에 고정된다.

**왜 문제인가**: ①의 레이아웃은 ③의 화면비·Safe Zone, ④의 시각적 리듬을 모두 정한다. 3안이 같은 배열이면 사람이 고를 수 있는 것은 Pod 순서뿐이다.

**개선안 (둘 중 하나)**
- **A. 한 번 호출로 3안 받기 (권장, S)**: `image_brief.md`가 이미 "한 호출에 3안, 서로 겹치지 않게"로 잘 동작한다(`image.py:100-103`). ① 출력은 작아서(5행) 경량 모델도 3안을 한 번에 쓸 수 있다.
  ```python
  class PodPlans(BaseModel):
      plans: list[PodOption] = Field(description="안별 방향 순서대로. 안끼리 1순위 Pod와 레이아웃 배열이 모두 달라야 함")
  ```
  프롬프트에 "안끼리 1순위 Pod를 다르게, L3를 두는 Pod를 다르게" 규칙을 넣고, 코드는 지금처럼 중복이면 그 안만 다시 만든다.
- **B. 병렬 유지 + 레이아웃 다양성 강제 (S)**: `avoid_orders_text`에 레이아웃 배열도 넣고, `check_pod_plan`에 "다른 안과 레이아웃 배열 동일" 시 `DuplicateOption`을 던진다. 또한 안별 방향(`pod.py:69-73`)에 **L3 히어로 Pod 지정**을 다르게 준다(예: 1안은 1순위 Pod를 L3, 2안은 L3 없이 L1 시작, 3안은 마지막 Pod를 L3).

어느 쪽이든 `pod.md`의 레이아웃 목록 순서를 안마다 섞어 보내면(코드에서 셔플) 위치 편향이 줄어든다.

---

### P1-6. 제품 모양 판정기가 관대·고온도·단일 참조라 사실상 동작하지 않는다 — P1 · M

**근거**
- `steps/image.py:134-161` `check_product`:
  - `get_chat_model()`을 그대로 써서 **temperature 0.9**(`config.py:16`)로 판정한다.
  - "제품이 일부만 보여 판단할 수 없으면 같은 것으로 봅니다"(`:148`) — 불확실하면 통과.
  - 비교 대상이 **주 참조 1장**(`references[0]`)뿐이다. 뒷면 렌즈 수처럼 `closed_views`에서 확인되는 특징은 비교 불가.
  - 출력이 `same_product: bool` 하나라 무엇을 확인했는지 남지 않는다.
- 실측: 56안 중 경고 0건. 반면 `p2_image.md:43-55`가 강조한 렌즈 수·카메라 섬 색, `p2_image.md:29-41`의 몸체 비율은 원래 가장 자주 틀리던 항목이다.
- `core/image_check.py` 이름과 달리 이 파일은 **입력 참조 사진**만 검사한다(`:1-7`). 생성 이미지의 품질 검사는 위 판정 하나뿐이다.

**왜 문제인가**: 제품 충실도는 이 파이프라인 결과물의 최소 조건이다. 냉장고 QA에서 13장 중 3장이 다른 모델이었다는 기록(`image.py:136`)이 있는데, 지금 판정기로는 그 비율을 다시 잴 방법이 없다.

**개선안**: 프로필에 **셀 수 있는 특징**을 두고, 판정기는 "같다/다르다" 대신 항목별 관측값을 돌려주게 한다. 비교는 코드가 한다.
```python
# core/profile.py
class Feature(BaseModel):
    key: str                 # rear_lenses
    question: str            # "How many circular camera lenses are inside the camera island? (flash is not a lens)"
    expected: str            # "2"
    states: list[str] = []   # 이 특징이 보이는 상태 (closed_back)
class ProductProfile(BaseModel):
    ...
    features: list[Feature] = []

# steps/image.py
class FeatureObs(BaseModel):
    key: str
    visible: bool
    value: str
class ImageQA(BaseModel):
    features: list[FeatureObs]
    device_count: int
    has_text_or_logo: bool = Field(description="화면·배경·제품 어디든 읽을 수 있는 글자·숫자·로고")
    has_border_or_band: bool
    body_color_matches: bool
    face_visible: bool
```
- Fold 예: `rear_lenses=2`, `camera_island_color="same as back"`, `closed_width_ratio="wide (about 0.63 × height)"`, `unfolded_wider_than_tall=yes`.
- 판정 호출은 **온도 0, thinking `medium`**, 참조는 그 상태의 `photos` 전부(주 참조 + `closed_views`)를 보낸다. 같은 판정기를 쓰기 위해 `get_chat_model()`에 `temperature`·`thinking_level` 인자를 받는 `get_judge_model()`을 따로 둔다(`llm.py:8-23`).
- 결과는 `ImageOption.qa`에 저장하고 `postprocess`(`image.py:476-485`)가 항목별 경고로 바꾼다. 치명 항목(device_count≠1, 렌즈 수 불일치, has_text)은 **자동으로 1회 재생성**하고 그래도 실패하면 경고로 남긴다(일일 100장 상한 `guard.py` 안에서).
- 판정기의 정확도는 3장의 "사람 라벨 50장" 세트로 재고, 오탐이 많은 항목은 경고로만 쓴다.

---

### P1-7. `[제품 컬러]`·`[화면 콘텐츠]` 자리표시가 치환되지 않는다 — P1 · S

**근거**
- `core/profile.py:16` 주석: "이미지 프롬프트에서 연출안의 제품 컬러로 바뀌는 자리". `:95-96`은 이 토큰이 없으면 강제로 넣는다.
- `steps/image.py:295` — `profile.device_rules.strip()`을 **그대로** 붙인다. `COLOR_TOKEN` 치환 코드가 저장소 어디에도 없다(`grep COLOR_TOKEN` → 정의·검사뿐).
- `core/profile.py:130` `screen_rules`의 `[화면 콘텐츠]`도 마찬가지.

**왜 문제인가**: 이미지 모델은 영어 문장 속 "Body color exactly [제품 컬러], matte."를 받는다. 아래 Input Data의 "- 제품 컬러 : 라벤더 — reference tone #…" 줄과 이어서 해석해 주길 기대하는 셈이다. 컬러 라인업이 여러 개인 시안에서 **몸체 색이 참조 사진 색(reference_color)으로 끌려가는** 실패의 직접 원인이 될 수 있다. 코드가 의도와 다르게 동작하는 버그다.

**개선안**: `build_image_prompt`에서 치환한다.
```python
color = _color_line(run, brief.color)   # 이미 있는 함수 (image.py:272-281)
device = profile.device_rules.strip().replace(COLOR_TOKEN, strip_hex(brief.color))
screen = profile.screen_rules.strip().replace("[화면 콘텐츠]", brief.screen_content)
```
eval에서 "몸체 색 일치율"(P1-6의 `body_color_matches`)을 치환 전/후로 비교해 효과를 확인한다.

---

### P1-8. Pod 간 이미지 톤 일관성 장치가 없다 — P1 · M

**근거**
- `steps/image.py:243-244` — 스타일 앵커는 `assets/product/style_anchor.*`가 있을 때만 붙는데, 저장소에 이 파일이 없다(`ls assets/product` 결과 5장뿐).
- `steps/image.py:370-386` `_other_pods` — 다른 Pod의 장면·컬러를 **겹치지 않게** 하는 정보만 준다. 일관성이 아니라 다양성 장치다.
- 무드는 텍스트 블록(`image_model.md:54-70`)으로만 통일한다.

**왜 문제인가**: 한 CRM 안의 5장이 서로 다른 색 보정·조명·배경 질감을 가지면 한 캠페인으로 읽히지 않는다. 원본 P2는 이를 위해 첨부 ②(스타일 앵커)를 명시했다(`p2_image.md:13`).

**개선안**
1. **실행별 스타일 앵커**: 사람이 처음 고른 Pod 이미지(또는 ③ 시작 전 따로 만든 "무드 보드" 1장)를 그 실행의 앵커로 저장하고, 이후 Pod 생성에 `_STYLE_CAPTION`(`image.py:34`)과 함께 붙인다.
   ```python
   def style_anchor(run: RunState) -> Path | None:
       for item in run.selected("pod")["items"]:
           slot = run.steps["image"].slots.get(item["pod"])
           if slot and slot.selected_option:
               return run_dir(run.id) / "images" / Path(slot.selected_option.content["image_url"]).name
       return _find_reference(settings.product_image_dir, _STYLE_ANCHOR)
   ```
   캡션은 지금 것으로 충분하지만, 앵커 속 제품을 따라 그리지 않도록 "Ignore the device, scene and props in it."을 덧붙인다.
2. **텍스트 팔레트 고정**: ③ 첫 Pod 생성 전에 무드·컬러로부터 `palette`(배경 톤 2~3색, 조명 방향, 색온도)를 LLM이 한 번 정하고, 모든 Pod의 Input Data에 같은 줄로 넣는다. 앵커 이미지 없이도 효과가 있다.
3. eval 지표: 최종 선택 5장의 색 통계(평균 L*a*b*, 채도 분산)를 코드로 재고, LLM 심사로 "한 캠페인처럼 보이는가"를 1~5점으로 본다.

---

### P1-9. 생성 이미지의 글자·띠·여러 대를 코드가 모른다 — P1 · S~M

**근거**: `image_model.md:19-31` Must 1~3(이어진 사진 한 장, 기기 1대, 글자 없음)은 프롬프트로만 요구한다. `image.py:183-195` `check_brief`는 **연출안 글**만 본다.

**개선안**
- 띠·테두리는 **AI 없이** 잡힌다(S):
  ```python
  def border_band(path: Path, frac: float = 0.04, std_max: float = 4.0) -> str | None:
      img = Image.open(path).convert("L"); a = np.asarray(img, dtype=float)
      h, w = a.shape; k = max(2, int(min(h, w) * frac))
      for name, strip in {"상단": a[:k], "하단": a[-k:], "좌측": a[:, :k], "우측": a[:, -k:]}.items():
          if strip.std() < std_max:
              return f"{name}에 단색 띠가 있습니다"
      return None
  ```
  생성 직후 이미지 크기의 화면비가 요청 비율과 다른지도 함께 본다(모델이 비율을 무시하면 `object-fit:cover`가 제품을 자른다, `crm.html.j2:30`).
- 글자·로고·기기 수·얼굴은 P1-6의 `ImageQA` 한 번 호출에 포함한다(추가 호출 없음).

---

### P1-10. 피드백이 다음 생성을 좋게 만드는지 확인할 수 없고, 강한 신호를 버린다 — P1 · M~L

**근거**
- `core/feedback.py:65-81` — 수집하는 것은 사람이 **글로 쓴** 피드백과 다시 생성·수정 요청 문장(`api/runs.py:60-64`)뿐이다.
- 사람이 카피를 **직접 고친 결과**(`SlotState.edited`, `state.py:177`)와 **어떤 안·어떤 방향을 골랐는지**(`selected`, `Option.angle`)는 피드백으로 쌓이지 않는다. 이것이 가장 비싸고 정확한 선호 신호다.
- `steps/improve.py:17,86` — 최근 60건만, 맥락은 300자로 잘라 보낸다(`:18,45`).
- `core/templates.py:368` `activate_version` — 개선안을 승인할 때 **이전 버전과 결과를 비교하는 단계가 없다.** 가이드가 늘어날수록 프롬프트가 길어지고 규칙끼리 충돌하는데, 이를 알 방법이 없다.
- 실측 피드백 예: "얼굴이 보이지 않게, 귀와 이어버드 위주로 가깝게 잘라 주세요" — 특정 실행의 이미지 한 장에 대한 요청이다. 이런 것이 템플릿 전체 `visual_guide`로 일반화될 위험이 있다(`improve.md:20`의 "신중하게"만으로는 약함).

**개선안**
1. **암묵 신호 수집 (S)**: 선택·수정 시점에 자동으로 기록한다.
   ```python
   # api/runs.py select 처리 뒤
   if body.edited and step_name == "copy":
       for before, after in zip(base.content["pods"], body.edited["pods"]):
           if before["headline"] != after["headline"] or before["body"] != after["body"]:
               add_feedback(run, user.id, FeedbackIn(step="copy", pod=after["pod"],
                   content=f"사람이 고침: '{before['headline']}' → '{after['headline']}' / 바디 diff …"), source="edit")
   ```
   `FeedbackSource`에 `"edit"`, `"select"`를 추가(`feedback.py:13`). 선택 기록은 "3안 중 angle X를 골랐다"만 남겨 방향별 선택률을 집계한다(어떤 angle이 계속 버려지면 angle 문구를 바꿀 근거).
2. **예시 은행 (M)**: 템플릿별로 **최종 조립까지 간 카피(사람 수정본 포함)**를 저장하고, 다음 실행의 카피 프롬프트에 페르소나가 가까운 1~2개를 "이 템플릿의 승인된 예"로 넣는다(P1-11과 연결). 프로필 가이드(규칙)보다 예시가 경량 모델의 톤을 훨씬 안정적으로 끌어온다.
3. **승인 전 회귀 비교 (M)**: 개선안이 생기면 3장의 골든 입력 3~5개로 "지금 버전 vs 개선안"을 자동 생성·채점하고, 승인 화면에 점수 차와 대표 결과를 보여 준다. 규칙 위반 수가 늘거나 LLM 심사 승률이 50% 미만이면 경고한다.
4. **범위 분류 (S)**: `improve.md`에 "한 실행·한 이미지에만 해당하는 요청(구도·크롭·특정 장면)은 `unaddressed`로 돌린다"를 추가하고, 피드백 입력에 `scope: 이번 실행만 / 이 제품 전체` 선택을 둔다.

---

### P1-11. 카피 프롬프트에 좋은 예시가 없다 — P1 · S

**근거**: `prompts/copy.md:59-63`은 헤드카피 유형별 한 줄 예만 있고, **Pod 하나 전체(헤드+바디+어미 배열+target_scene+factcheck)의 완성 예**가 없다. `pod.md`도 같다. 반면 잘못된 예는 많다(`copy.md:23,25,28,52`).

**왜 문제인가**: 경량 모델은 규칙 목록보다 예시를 더 잘 따른다. 금지 예만 많고 모범 예가 없으면 모델이 "안전한" 정형 문장("…를 경험해 보세요")으로 수렴한다. 실측 바디카피 대부분이 "…해 보세요. …합니다. …죠."의 같은 리듬이다.

**개선안**: 제품과 무관한 가상 제품으로 **완성 예 1개**(Pod 2개 분량)를 system 끝에 둔다. 실제 제품 스펙을 쓰면 그대로 베끼므로 가상 제품을 쓴다.
```
# 완성 예 (형식과 문장 결만 참고. 내용·수치는 절대 옮기지 않습니다)
[가상 제품 스펙] 무게: 180g, 아쿠아 코팅 / 배터리: 3,000mAh, 15분 만에 50% 충전
- 무게 | 헤드: 180g이 바꾼 하루 (c) | 바디: 180g의 가벼운 바디에 아쿠아 코팅을 더했습니다. 등굣길 버스에서 한 손으로 들어도 부담이 없죠. 체육복 주머니에 넣고 가볍게 움직여 보세요. (습니다→죠→보세요)
  target_scene: 등굣길 버스에서 / factcheck: 180g ← "180g", 아쿠아 코팅 ← "아쿠아 코팅"
- 배터리 | 헤드: 15분이면, 다시 시작 (a) | 바디: 쉬는 시간 15분 충전으로 최대 50%까지 채워 보세요. 3,000mAh 배터리를 탑재했습니다. 충전이 짧아 다음 수업 전에 끝나죠. (보세요→습니다→죠)
```
템플릿별 예시 은행(P1-10-2)이 생기면 이 자리를 실제 승인 예시로 바꾼다.

---

### P1-12. 문서가 실제로 없는 검사를 있다고 적는다 — P1 · S

**근거**
- `docs/plan.md:12` "이미 사용된 1순위 Pod" 입력, `:28` "어미 배열 중복, 1순위 중복 … 검사".
- `docs/submission.md:9,40` 동일.
- 실제: `b8b2013 refactor: '이미 사용된 1순위 Pod' 입력·검사 제거`로 입력이 없어졌고, 어미 배열 검사는 처음부터 없다(P1-1).

**왜 문제인가**: 제출·발표 문서가 품질 보증 범위를 과장하면, 리뷰어가 경고 0건을 "규칙 통과"로 오해한다. 또 P1 원본의 "타겟(P1/P2/P3)마다 1순위 Pod를 다르게" 의도가 사라졌다는 사실이 기록에 남지 않는다.

**개선안**: 문서를 코드에 맞춘다. 1순위 중복 의도를 되살리고 싶다면 입력 대신 **같은 템플릿의 최근 실행에서 고른 1순위 Pod**를 코드가 찾아 `avoid_orders`처럼 알려 주는 방식이 입력 부담 없이 원래 의도를 지킨다.
```python
def recent_first_pods(template_id: int, persona: str, limit: int = 3) -> list[str]: ...
# pod.md human 끝: "[같은 제품의 다른 타겟이 이미 1순위로 쓴 Pod] … — 가능하면 다른 Pod를 1순위로"
```

---

### P2-1. 이미지 해상도가 1K라 1440px 풀블리드에서 흐리다 — P2 · S

**근거**: 실측 생성 이미지 1344×768·1184×864 등. `providers/image.py:249` `ImageConfig(aspect_ratio=ratio)`만 주고 크기를 지정하지 않는다. `crm.html.j2:39,44`는 L2·L3 이미지를 1440px로 표시한다(레티나에서는 2880px 필요).

**개선안**: 사용하는 Vertex 이미지 모델이 `image_size`를 지원하면 L2·L3만 `"2K"`로 요청한다(비용·시간 증가가 있으므로 레이아웃별로). 지원하지 않으면 다운로드 ZIP에서 L2·L3 이미지만 고품질 업스케일(로컬 Lanczos)이라도 한다. 어느 쪽이든 `ImageOption`에 실제 픽셀 크기를 저장하고 1440px 미만이면 ④에서 경고한다.

### P2-2. 시드·실제 모델·프롬프트 버전이 기록되지 않는다 — P2 · S

**근거**: `steps/image.py:442` `seed=random.randint(...)` — 저장하지 않는다. `providers/image.py:211-234` — 429면 `gemini-2.5-flash-image`로 **조용히** 바뀌는데 어느 모델로 그렸는지 안에 남지 않는다. 텍스트 안에도 프롬프트 파일 버전·프로필 버전이 없다.

**왜 문제인가**: 같은 실행 안에서도 대체 모델로 그린 이미지는 품질이 다르다. eval에서 "프롬프트를 바꿔서 좋아졌나, 모델이 바뀌어서인가"를 구분할 수 없다.

**개선안**
```python
class ImageOption(BaseModel):
    ...
    seed: int | None = None
    model: str | None = None          # _call_with_backoff가 실제로 쓴 모델
class Option(BaseModel):
    ...
    meta: dict[str, str] = {}         # {"prompt_sha": "...", "profile_version": "3", "model": "gemini-3.5-flash", "thinking": "low"}
```
`load_prompt`(`core/prompts.py:11-21`)에서 파일 해시를 함께 돌려주면 된다. 화면에는 대체 모델로 그린 안에 작은 표시를 단다.

### P2-3. 카피 보정 호출이 순차·다단계라 느리다 — P2 · M

**근거**: `copy.py:255-266` — 생성 1 → 과장 보정 1 → (헤드 줄이기 최대 2 ‖ 바디 줄이기 최대 2). 안 하나에 최대 6호출이 **순차**로 걸린다. `plan.md:138` ② 약 12초의 대부분이 이 꼬리다. P1-1·P1-4를 더하면 더 늘어난다.

**개선안**: 검사기를 먼저 모두 돌려 **Pod별 위반 목록을 한 번에 모은 뒤, "통합 보정" 호출 1번**으로 고친다(과장·근거 없음·조건 누락·어미·길이를 함께 지시). 결과를 다시 검사해 남은 위반만 1회 더 보낸다. 지금의 `_keeps_facts`·장면 보존 검사는 그대로 수용 조건으로 쓴다. 호출 수가 최대 6 → 보통 1~2로 줄고, 서로 다른 보정이 앞 보정 결과를 깨는 문제(과장 보정이 길이를 늘림, `copy.py:247-248` 주석)도 사라진다.

### P2-4. 온도·생각 수준이 단계 구분 없이 하나다 — P2 · S

**근거**: `config.py:16` `llm_temperature=0.9`, `:30` `vertex_thinking_level="low"`가 생성·보정·판정 모두에 쓰인다(`llm.py:15-23`, `image.py:156`, `improve.py:90`).

**개선안**: 용도별로 나눈다.

| 용도 | 온도 | thinking | 이유 |
|---|---|---|---|
| ①②③ 안 생성 | 기본값(Gemini 3 계열은 1.0 권장) | low | 다양성 필요. 낮은 온도는 P1-5 수렴을 악화 |
| 보정(tone_down·shorten·통합 보정) | 0~0.3 | low | 지시 이행만 필요 |
| 근거 판정·이미지 QA·eval 심사 | 0 | medium | 재현성·정확도 |
| 개선안(improve)·프로필 생성 | 0.3 | medium | 긴 JSON 정합성 |

`get_chat_model()`을 `get_chat_model(kind: Literal["generate","repair","judge"])`로 바꾸고 `lru_cache`를 kind별로 둔다.

### P2-5. 참조 사진을 원본 해상도 PNG로 매번 보낸다 — P2 · S

**근거**: `providers/image.py:274-275` `_image_part`가 파일 바이트를 그대로 보낸다. 기본 참조는 1920×1280 PNG(약 200~380KB) 3~5장 + 추가 사진까지 매 이미지 호출마다 전송된다. `profile.py`는 1024로 줄여 보내는데(`steps/profile.py:28`) 이미지 생성 경로는 그렇지 않다.

**개선안**: 주 참조는 긴 변 1536px, 나머지(컬러 라인업·측면 시트·추가 사진)는 1024px JPEG(q90)로 한 번 변환해 실행 폴더에 캐시한다. 입력 토큰·업로드 시간이 줄고, eval로 제품 충실도 저하가 없는지 확인한다.

### P2-6. HTML 접근성·다크모드·폰트·이메일 호환 — P2 · M

**근거와 개선안** (`templates/crm.html.j2`)
- **alt**: `:76` `alt="{{ s.pod }} 이미지"`(P3 규칙 그대로)는 정보가 없다. 연출안 `concept`(한국어 한 줄)이 이미 있으므로 `alt="{{ s.alt or s.pod ~ ' 이미지' }}"`로 하고 `build_html_input`(`render.py:20-31`)에서 `brief.concept`을 넘긴다.
- **이미지 크기 속성**: `<img>`에 `width`/`height`가 없어 로드 전 레이아웃이 흔들린다. 실제 픽셀 크기(P2-1에서 저장)를 넣는다.
- **한글 폰트**: `:18` 폰트 스택에 `SamsungOneKorean`을 적었지만 `@font-face`가 없다. 라틴은 SamsungOne, 한글은 시스템 폰트라 "201g이 만드는"처럼 섞인 헤드카피에서 숫자와 한글의 굵기·기준선이 어긋난다. 안드로이드·리눅스용 `'Noto Sans KR'`도 스택에 없다. SamsungOneKorean 파일을 확보하면 `unicode-range`로 나눠 싣고, 없으면 스택 끝에 `'Noto Sans KR', 'Noto Sans CJK KR'`을 추가한다.
- **다크모드**: `<meta name="color-scheme" content="light only">`와 `:root{color-scheme:light}`를 넣어 OS 다크모드·메일 앱의 자동 색 반전으로 흰 배경·검은 글자가 뒤집히는 것을 막는다.
- **반응형**: `body{width:1440px}`(P3 원본 규칙)라 모바일에서 가로 스크롤이 난다. P3를 지키는 기본 출력은 두고, 미리보기·ZIP에 `@media (max-width: 767px)` 변형(1열, 이미지 100%, 헤드 28px)을 선택 옵션으로 추가한다.
- **이메일 클라이언트**: 최종 매체가 **이메일 CRM**이라면 지금 템플릿(`display:flex`, `position:absolute`, `aspect-ratio`, `linear-gradient`, `<style>`의 클래스 선택자, `@font-face`)은 Gmail·Outlook에서 대부분 무시된다. 매체를 먼저 확정하고, 이메일이면 `crm_email.html.j2`를 **표(table) 레이아웃 + 인라인 스타일 + 600~720px 폭**으로 별도 두고 L3 오버레이는 "이미지 아래 검정 텍스트 블록"으로 대체한다. `html_input.json`(P1 [8] 형식)은 그대로 쓰면 된다(조립이 결정적이라 템플릿 하나 더 두는 비용이 작다).

### P2-7. 입력 검증 부족 — P2 · S

**근거**: 실측 실행에 제품명 "Glaxy Watch Ultra 2"(오타), "RS84DG5602M9"(모델 코드)가 그대로 쓰였다. `product_page.md:20-22`는 페이지 가져오기에서만 모델 코드를 막는다. 직접 입력은 `state.py:67` `min_length=1`뿐이다. 제품명은 모든 카피의 `copy_sources`(`copy.py:311`)에 들어가므로, 틀린 제품명은 근거 대조까지 통과한다.

**개선안**: 모델 코드 패턴(`^[A-Z]{2}\d{2}[A-Z0-9]{6,}$`, `SM-\w+`) 경고, 템플릿의 제품명과 편집 거리 1~2인 입력 경고("Glaxy" → "Galaxy").

---

## 3. 평가(eval) 체계 제안

지금은 프롬프트·프로필을 바꿔도 "좋아졌다"를 사람이 몇 개 눈으로 보고 판단한다. 아래는 회사 GCP Vertex만으로 돌리는 최소 체계다.

### 3.1 구성

```
backend/eval/
  golden/                 # 골든 입력 (RunInput JSON) + 사람이 고른 기준 결과(선택)
    fold_hot_gamer.json
    fold_warm_fashion.json
    fold_cold_business.json
    watch9_teen_hot.json
    buds4_commuter_warm.json
    fridge_couple_cold.json
    fold_empty_spec_edge.json   # 스펙 빈 Pod (P0-1 회귀)
    fold_decimal_edge.json      # 19.8%, ±0.5℃ (P1-2 회귀)
  labels/images.csv       # 사람 라벨 이미지 50장: 제품 일치/렌즈 수/글자 유무 (판정기 정확도 측정용)
  run_eval.py             # 생성 → 채점 → results/{timestamp}_{git_sha}.json
  compare.py              # 두 결과 파일 비교 리포트 (markdown)
  judges/
    copy_judge.md         # LLM 심사 프롬프트 (점수형)
    copy_pairwise.md      # A/B 비교 프롬프트
```
- 골든 입력은 `data/app.db`의 실제 실행(`scripts/import_runs.py`가 이미 있음)에서 뽑아 만든다. 6~8개, 무드 3종 × 제품 3~4종 × 엣지 케이스 2개.
- 이미지까지 매번 돌리면 비싸므로 **텍스트(①②③-a 연출안)는 매번, 이미지는 주 1회 또는 프롬프트 변경 시만** 돌린다. 이미지 1회 = 골든 4개 × 5 Pod × 1장 = 20장(하루 상한 100장 안).

### 3.2 지표

| 층 | 지표 | 계산 | 목표 |
|---|---|---|---|
| 규칙(코드) | 안당 경고 수, 항목별 위반율 | `check_pod_plan`·`check_copy`(P1-1~3 확장 포함)·`check_brief` 재사용 | 감소 |
| 규칙(코드) | 레이아웃 배열 고유 수 / 3안 | P1-5 | 3 |
| 규칙(코드) | 실제 어미 배열 중복률, 계산 유형 vs 신고 유형 일치율 | P1-1 | 0%, 참고 |
| 근거 | unsupported 주장 수 / 안 | P1-4 판정기 | 0 |
| 근거 | 판정기 자체 정확도 | 사람 라벨 30개 주장 | ≥ 90% |
| 품질(LLM 심사) | 타겟 적합·자연스러움·소구 강도 일치·Pod 간 다양성 1~5점 | `copy_judge.md`, 심사 모델은 생성과 다른 `gemini-3.1-pro-preview`(`plan.md:126` 확인된 모델), 온도 0 | 참고(절대값보다 변화) |
| 품질(A/B) | 기준 버전 대비 승률 | `copy_pairwise.md`, A/B 순서를 바꿔 2회 → 둘 다 이긴 경우만 승 | ≥ 50%면 통과 |
| 이미지 | 제품 특징 일치율, 글자·띠·여러 대 비율, 몸체 색 일치율 | P1-6 `ImageQA` + P1-9 띠 검사 | 일치 ≥ 90%, 결함 ≤ 5% |
| 이미지 | 판정기 정확도 | `labels/images.csv` 50장 | 재현율 ≥ 80% |
| 비용·시간 | 단계별 호출 수, 소요 시간, 이미지 장 수 | 로그 | 회귀 없음 |

### 3.3 LLM 심사 프롬프트 예 (`judges/copy_judge.md`)

```
## system
당신은 삼성닷컴 CRM 카피 심사위원입니다. 아래 기준으로 각 1~5점을 매기고, 점수마다 근거가 된 카피 구절을 인용합니다.
점수를 먼저 정하지 말고 근거를 먼저 쓴 뒤 점수를 정합니다.
1. 타겟 적합: 장면·어휘가 [타겟 페르소나]의 하루에 실제로 있을 법한가 (누구에게나 맞는 말이면 2점 이하)
2. 소구 강도: HOT=직설·몰입 / WARM=감각·스타일 / COLD=간결·효율 에 맞는가
3. 자연스러움: 광고 문장으로 어색한 조사·번역투·명사 나열이 없는가
4. 다양성: Pod끼리 문장 구조·리듬이 반복되지 않는가
5. 정보 밀도: 스펙의 핵심 수치·기능명이 효익과 연결되어 있는가 (스펙 나열이면 2점 이하)
사실 여부는 판단하지 않습니다 (별도 근거 판정기가 함).
## human
[타겟 페르소나] {persona} / [소구 강도] {mood}
[Pod별 스펙] {specs}
[카피] {copy}
```
스키마: `{criteria: [{name, quote, reason, score}], overall: int}`.

### 3.4 회귀 비교 흐름

```
uv run python -m eval.run_eval --stage pod,copy,brief --label "copy.md few-shot 추가"
uv run python -m eval.compare results/2026-12-02_ab12cd.json results/2026-12-03_ef34gh.json
```
- `run_eval.py`는 앱의 `Step` 클래스를 그대로 불러 쓴다(`PodStep().generate_slot(run, "main")` → 첫 안 선택 → `CopyStep` …). 서버·DB 없이 메모리의 `RunState`로 돈다. 사람 선택은 "경고가 가장 적은 안"을 자동으로 고르는 규칙으로 대신한다.
- 같은 입력을 2회씩 돌려 분산을 함께 보고한다(온도가 있어서 1회 비교는 잡음이 크다).
- `compare.py` 리포트: 지표 표(이전/이후/차이), 악화된 항목의 대표 예 3개, A/B 승률. 이 리포트를 PR 본문에 붙이는 것을 프롬프트 변경의 규칙으로 한다.
- **프로필 개선안 승인(P1-10-3)도 같은 러너**로 "현재 active vs proposed" 비교를 돌린다.

### 3.5 비용 감각 (텍스트만, 골든 8개 × 2회)
① 3호출 + ② (3생성 + 보정 ~3 + 근거 판정 3) + ③-a 5호출 + 심사(점수 3 + A/B 6) ≈ 안당 30호출 × 16 ≈ **500호출 내외**, flash 기준 몇 분·소액이다. 이미지는 별도 주간 실행으로 20장.

---

## 4. 실행 순서

| 순서 | 묶음 | 항목 | 이유 |
|---|---|---|---|
| 1 | 즉시 고치기 (하루) | P0-1, P0-2, P1-2, P1-7, P1-12 | 결과물이 깨지거나 코드가 의도와 다르게 동작하는 것. 모두 S |
| 2 | 측정 기반 만들기 (1~2일) | 3장 eval 골격(골든 입력·규칙 채점·재채점 스크립트), P2-2 메타 기록 | 이후 모든 개선의 효과를 숫자로 보기 위해 먼저 둔다. 현재 버전 점수를 기준선으로 저장 |
| 3 | 카피 검사 보강 (2일) | P1-1, P1-3, P1-11 | 코드 검사만으로 잡히는 위반이 많고, few-shot은 비용 없이 품질을 올림. eval로 위반율 감소 확인 |
| 4 | 근거·다양성 (2일) | P1-4, P1-5, P2-3(통합 보정), P2-4 | 근거 판정을 넣으면서 보정 호출을 통합해 지연 증가를 상쇄 |
| 5 | 이미지 충실도·일관성 (3일) | P1-6, P1-9, P1-8, P2-1, P2-5 | 판정기 정확도를 사람 라벨 50장으로 먼저 재고 나서 자동 재생성을 켠다 |
| 6 | 학습 루프 (2~3일) | P1-10 (암묵 신호 → 예시 은행 → 승인 전 회귀 비교) | eval 러너가 있어야 "피드백이 좋아지게 했는가"를 보여 줄 수 있다 |
| 7 | 출력 매체 다듬기 | P2-6, P2-7 | 매체(웹 vs 이메일) 확정 후 |

각 묶음은 끝날 때 `compare.py` 리포트로 이전 묶음 대비 지표를 남긴다. 지표가 나빠진 변경은 되돌린다.
