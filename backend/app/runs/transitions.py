import hashlib
import json

from app.core import store
from app.core.domain import LAYOUT_RATIOS, NO_SAFE_ZONE
from app.core.render import build_html_input, render_crm
from app.core.state import MAIN_SLOT, STEP_ORDER, RunState
from app.steps import STEPS
from app.steps.copy import CopyOption

COPY_CHANGED = "이미지를 만든 뒤 이 Pod의 카피가 바뀌었습니다"

Snapshot = dict[str, dict[str, str]]


def is_done(run: RunState, step_name: str) -> bool:
    previous = run.previous_step(step_name)
    return (previous is None or is_done(run, previous)) and run.is_complete(step_name)


def missing_steps(run: RunState) -> list[str]:
    return [name for name in STEP_ORDER if not run.is_complete(name)]


def basis(run: RunState, step_name: str) -> str:
    upstream = {}
    for name in STEP_ORDER[: STEP_ORDER.index(step_name)]:
        slot = run.steps[name].slots.get(MAIN_SLOT)
        upstream[name] = slot.selected_option.content if slot and slot.selected_option else None
    return hashlib.sha1(json.dumps(upstream, sort_keys=True, ensure_ascii=False).encode()).hexdigest()[:12]


def basis_changed(run: RunState) -> bool:
    job = run.job
    return job is not None and job.basis is not None and basis(run, job.step) != job.basis


def snapshot(run: RunState) -> Snapshot:
    result: Snapshot = {}
    if run.is_complete("copy"):
        for p in run.selected("copy")["pods"]:
            result[p["pod"]] = {"headline": p["headline"], "body": p["body"]}
    return result


def apply_change(run: RunState, step_name: str, before: Snapshot) -> None:
    if step_name == "pod" and run.is_complete("pod"):
        follow_pod_order(run)

    after = snapshot(run)
    plan = {item["pod"]: item["layout"] for item in run.selected("pod")["items"]} if run.is_complete("pod") else {}
    for pod, slot in run.steps["image"].slots.items():
        notes = [n for n in slot.stale if not n.startswith("레이아웃")]
        if pod in before and pod in after and before[pod] != after[pod] and COPY_CHANGED not in notes:
            notes.append(COPY_CHANGED)
        option = slot.selected_option or (slot.options[0] if slot.options else None)
        layout = plan.get(pod)
        if option and layout:
            brief = option.content["brief"]
            if brief["ratio"] not in LAYOUT_RATIOS[layout]:
                notes.append(f"레이아웃이 {layout}로 바뀌어 이미지 화면비({brief['ratio']})가 맞지 않습니다")
            elif layout == "L3" and brief["safe_zone"] == NO_SAFE_ZONE:
                notes.append("레이아웃이 L3로 바뀌었지만 이 이미지에는 글자를 얹을 빈 자리(Safe Zone)가 없습니다")
        slot.stale = notes

    if run.html is not None:
        if missing_steps(run):
            run.html = None
        else:
            render(run)


def follow_pod_order(run: RunState) -> None:
    slot = run.steps["copy"].slots.get(MAIN_SLOT)
    if slot is None:
        return
    order = [item["pod"] for item in run.selected("pod")["items"]]
    rank = {pod: i for i, pod in enumerate(order)}
    step = STEPS["copy"]
    for option in [*slot.options, *([slot.edited] if slot.edited else []), *slot.kept_edits.values()]:
        pods = sorted(option.content["pods"], key=lambda p: rank.get(p["pod"], len(order)))
        copy = CopyOption.model_validate({**option.content, "pods": pods})
        option.warnings = step.postprocess(run, MAIN_SLOT, copy)
        option.content = copy.model_dump()


def render(run: RunState) -> None:
    html_input = build_html_input(run)
    run.html = render_crm(run, html_input)
    (store.run_dir(run.id) / "html_input.json").write_text(json.dumps(html_input, ensure_ascii=False, indent=2), encoding="utf-8")
