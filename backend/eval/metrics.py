"""생성 결과 한 건을 숫자 지표로 만든다. 검사 로직은 앱 코드(steps/·core/)를 그대로 불러 쓴다 (여기서 규칙을 다시 짜지 않는다).

지표 이름 규칙: `단계.이름`. 방향(낮을수록/높을수록 좋음)은 METRIC_DIRECTION에 둔다 (compare.py가 악화 여부를 판단).
"""

from statistics import mean
from typing import Any

from app.core.domain import pod_rules
from app.core.state import RunInput, RunState
from app.steps.copy import (
    BODY_MAX,
    HEADLINE_MAX,
    CopyOption,
    check_copy,
    copy_sources,
    missing_conditions,
    unsourced_claims,
    unsourced_numbers,
)
from app.steps.image import ImageBrief, check_brief
from app.steps.pod import PodOption, check_pod_plan

# check_copy 경고 문구 → 지표. 별도 함수가 없는 규칙(근거 인용·타겟 장면·헤드카피 유형·순서)은 check_copy의 경고를 센다
_COPY_WARNING_KINDS = {
    "copy.unsourced_factcheck": "입력 스펙에 없는 근거",
    "copy.missing_scene": "타겟 사용 장면이 없습니다",
    "copy.headline_type_violations": "헤드카피 구조 유형을",
    "copy.headline_type_overuse": "같은 헤드카피 유형을",
    "copy.order_mismatch": "Pod 순서가 ①에서 고른 순서와 다릅니다",
}

# +1: 높을수록 좋음, -1: 낮을수록 좋음, 0: 참고용 (방향 없음)
METRIC_DIRECTION: dict[str, int] = {
    "pod.options": +1,
    "pod.failures": -1,
    "pod.warnings": -1,
    "pod.layout_kinds": +1,
    "pod.unique_orders": +1,
    "pod.unique_layout_sequences": +1,
    "copy.options": +1,
    "copy.failures": -1,
    "copy.warnings": -1,
    "copy.headline_over": -1,
    "copy.body_over": -1,
    "copy.unsourced_numbers": -1,
    "copy.unsourced_claims": -1,
    "copy.missing_conditions": -1,
    **{name: -1 for name in _COPY_WARNING_KINDS},
    "copy.headline_types": +1,
    "copy.ending_dup_rate": -1,
    "copy.scene_rate": +1,
    "copy.headline_len": 0,
    "copy.body_len": 0,
    "brief.warnings": -1,
    "brief.prompt_len": 0,
    "time.pod_sec": 0,
    "time.copy_sec": 0,
    "time.brief_sec": 0,
    "judge.overall": +1,
    "judge.타겟 적합": +1,
    "judge.소구 강도": +1,
    "judge.자연스러움": +1,
    "judge.다양성": +1,
    "judge.정보 밀도": +1,
    "error": -1,
}


def pod_option_metrics(content: dict[str, Any], run_input: RunInput) -> dict[str, float]:
    plan = PodOption.model_validate(content)
    return {
        "pod.warnings": len(check_pod_plan(plan, run_input.pod_names)),
        "pod.layout_kinds": len({item.layout for item in plan.items}),
    }


def pod_slot_metrics(options: list[dict[str, Any]], run_input: RunInput) -> dict[str, float]:
    """①은 안끼리 순서·레이아웃 배열이 달라야 하므로 안 묶음 단위 지표도 본다."""
    plans = [PodOption.model_validate(o) for o in options]
    return {
        "pod.unique_orders": len({tuple(i.pod for i in p.items) for p in plans}),
        "pod.unique_layout_sequences": len({tuple(i.layout for i in p.items) for p in plans}),
    }


def copy_option_metrics(content: dict[str, Any], run: RunState, plan_pods: list[str]) -> dict[str, float]:
    """카피안 하나. 앱이 경고로 보여 주는 것과 같은 함수로 센다 (check_copy는 eyebrow를 고치므로 복사본에 돌린다)."""
    copy = CopyOption.model_validate(content)
    sources = copy_sources(run)
    warnings = check_copy(copy.model_copy(deep=True), plan_pods, sources)
    metrics: dict[str, float] = {
        "copy.warnings": len(warnings),
        "copy.headline_over": sum(len(p.headline) > HEADLINE_MAX for p in copy.pods),
        "copy.body_over": sum(len(p.body) > BODY_MAX for p in copy.pods),
        "copy.unsourced_numbers": sum(
            len(unsourced_numbers(f"{p.headline} {p.body}", sources.get(p.pod, ""))) for p in copy.pods
        ),
        "copy.unsourced_claims": sum(
            len(unsourced_claims(f"{p.headline} {p.body}", sources.get(p.pod, ""))) for p in copy.pods
        ),
        "copy.missing_conditions": sum(
            len(missing_conditions(p.headline, p.body, sources.get(p.pod, ""))) for p in copy.pods
        ),
        "copy.headline_types": len({p.headline_type for p in copy.pods}),
        # 신고한 어미 배열이 Pod끼리 겹치는 비율 (0 = 모두 다름)
        "copy.ending_dup_rate": 1 - len({p.ending_order for p in copy.pods}) / len(copy.pods) if copy.pods else 0,
        # 바디에 타겟 장면이 들어간 Pod 비율 (check_copy의 장면 경고가 없는 Pod)
        "copy.scene_rate": mean(
            not any(f"[{p.pod}]" in w and _COPY_WARNING_KINDS["copy.missing_scene"] in w for w in warnings)
            for p in copy.pods
        )
        if copy.pods
        else 0,
        "copy.headline_len": mean(len(p.headline) for p in copy.pods) if copy.pods else 0,
        "copy.body_len": mean(len(p.body) for p in copy.pods) if copy.pods else 0,
    }
    for name, marker in _COPY_WARNING_KINDS.items():
        metrics[name] = sum(marker in w for w in warnings)
    return metrics


def brief_metrics(brief: dict[str, Any], prompt: str, layout: str, run_input: RunInput) -> dict[str, float]:
    parsed = ImageBrief.model_validate(brief)
    return {
        "brief.warnings": len(check_brief(parsed, layout, run_input.color_list, run_input.mood)),
        "brief.prompt_len": len(prompt),
    }


def average(rows: list[dict[str, float]]) -> dict[str, float]:
    """여러 안(또는 여러 실행)의 지표를 이름별 평균으로. 어떤 행에 없는 지표는 있는 행끼리만 평균한다."""
    names = dict.fromkeys(name for row in rows for name in row)
    return {name: mean(row[name] for row in rows if name in row) for name in names}


def rule_reference(run_input: RunInput) -> dict[str, int]:
    """이 입력의 Pod 수로 정해지는 규칙 기준값 (리포트 참고용)."""
    rules = pod_rules(len(run_input.pods))
    return {
        "pods": rules.count,
        "min_moved": rules.min_moved,
        "min_layouts": rules.min_layouts,
        "min_headline_types": rules.min_headline_types,
    }
