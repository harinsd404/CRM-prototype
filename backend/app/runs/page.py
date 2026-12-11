import io
import re
import zipfile
from collections.abc import Callable
from typing import Any

from pydantic import BaseModel, Field

from app.config import BACKEND_DIR, settings
from app.core import store
from app.core.errors import BadRequest, NotFound
from app.core.render import build_html_input, render_crm
from app.core.state import MAIN_SLOT, ImageAdjust, RunState
from app.runs.selection import edited_option, ensure_idle
from app.runs.transitions import apply_change, missing_steps, render, snapshot
from app.steps import STEPS

FONTS_DIR = BACKEND_DIR / "assets" / "fonts"


class CopyText(BaseModel):
    headline: str
    body: str


class PageEdit(BaseModel):
    """④ 시안 수정 화면에서 고친 값. 비운 항목은 그대로 둔다."""

    items: list[dict[str, Any]] | None = None
    copy_: dict[str, CopyText] = Field(default={}, alias="copy")
    images: dict[str, int] = {}
    adjust: dict[str, ImageAdjust] = {}


def with_base(html: str) -> str:
    base = settings.base_path.rstrip("/")
    return html.replace("/api/", f"{base}/api/") if base else html


def _edit_selected(run: RunState, step_name: str, change: Callable[[dict[str, Any]], dict[str, Any]]) -> None:
    slot = run.steps[step_name].slots[MAIN_SLOT]
    current = slot.selected_option
    assert slot.selected is not None and current is not None
    before = snapshot(run)
    slot.edited = edited_option(STEPS[step_name], run, MAIN_SLOT, current.angle, change(current.content))
    apply_change(run, step_name, before)


def _copy_change(run: RunState, edit: PageEdit) -> Callable[[dict[str, Any]], dict[str, Any]]:
    def change(content: dict[str, Any]) -> dict[str, Any]:
        plan_pods = {item["pod"] for item in run.selected("pod")["items"]}
        current = [p for p in content["pods"] if p["pod"] in plan_pods]
        if unknown := set(edit.copy_) - {p["pod"] for p in current}:
            raise BadRequest(f"카피에 없는 Pod입니다: {', '.join(sorted(unknown))}")
        pods = [{**p, **edit.copy_[p["pod"]].model_dump()} if p["pod"] in edit.copy_ else p for p in current]
        return {**content, "pods": pods}

    return change


def apply_edit(run: RunState, edit: PageEdit) -> None:
    if missing_steps(run):
        raise BadRequest("①~③ 단계를 모두 고른 뒤에 시안을 고칠 수 있습니다.")

    if edit.items is not None:
        items = edit.items
        _edit_selected(run, "pod", lambda content: {**content, "items": items})

    if edit.copy_:
        _edit_selected(run, "copy", _copy_change(run, edit))

    for pod, index in edit.images.items():
        slot = run.steps["image"].slots.get(pod)
        if slot is None:
            raise BadRequest(f"이미지 단계에 '{pod}' 슬롯이 없습니다.")
        if not 0 <= index < len(slot.options):
            raise BadRequest(f"'{pod}' 이미지는 0~{len(slot.options) - 1}번 안 중에서 고를 수 있습니다.")
        before = snapshot(run)
        slot.choose(index)
        apply_change(run, "image", before)

    if edit.adjust:
        urls = {o.content["image_url"] for s in run.steps["image"].slots.values() for o in s.options}
        if unknown := set(edit.adjust) - urls:
            raise BadRequest(f"이 실행에 없는 이미지입니다: {', '.join(sorted(unknown))}")
        for url, adjust in edit.adjust.items():
            if adjust.is_default:
                run.image_adjust.pop(url, None)
            else:
                run.image_adjust[url] = adjust

    if missing := missing_steps(run):
        raise BadRequest(f"고친 결과 시안을 조립할 수 없습니다. 고르지 않은 단계가 생깁니다: {', '.join(missing)}")


def preview_edit(run: RunState, edit: PageEdit) -> RunState:
    run.html = None
    apply_edit(run, edit)
    run.html = with_base(render_crm(run, build_html_input(run)))
    return run


def save_edit(run_id: str, edit: PageEdit) -> RunState:
    def apply(run: RunState) -> None:
        ensure_idle(run, "생성·수정 작업이 도는 중입니다. 작업이 끝난 뒤에 적용해 주세요.")
        apply_edit(run, edit)
        render(run)

    return store.mutate_run(run_id, apply)


def assemble(run_id: str) -> RunState:
    def apply(run: RunState) -> None:
        if missing := missing_steps(run):
            raise BadRequest(f"아직 선택하지 않은 단계가 있습니다: {', '.join(missing)}")
        render(run)

    return store.mutate_run(run_id, apply)


def preview_html(run: RunState) -> str:
    if run.html is None:
        raise NotFound("아직 조립된 시안이 없습니다.")
    return with_base(run.html)


def build_zip(run: RunState) -> bytes:
    if run.html is None:
        raise NotFound("아직 조립된 시안이 없습니다.")
    folder = store.run_dir(run.id)
    html = run.html.replace(f"/api/files/{run.id}/images/", "images/").replace("/api/assets/fonts/", "fonts/")
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("index.html", html)
        for name in sorted(set(re.findall(r'src="images/([^"]+)"', html))):
            zf.write(folder / "images" / name, f"images/{name}")
        for name in sorted(set(re.findall(r"url\('fonts/([^']+)'\)", html))):
            if (FONTS_DIR / name).exists():
                zf.write(FONTS_DIR / name, f"fonts/{name}")
        if (folder / "html_input.json").exists():
            zf.write(folder / "html_input.json", "html_input.json")
    return buffer.getvalue()
