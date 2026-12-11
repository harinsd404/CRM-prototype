import asyncio
import logging
from datetime import datetime
from typing import Any

from fastapi import APIRouter, HTTPException
from fastapi.responses import HTMLResponse, Response
from pydantic import BaseModel, Field

from app.api.auth import CurrentUser
from app.config import settings
from app.core import guard, store
from app.core.db import User
from app.core.feedback import FeedbackIn, add_feedback
from app.core.state import MAIN_SLOT, STEP_ORDER, RunInput, RunState, StepName
from app.core.templates import TemplateOut, get_template
from app.runs import generation, page, selection, template
from app.runs.jobs import jobs
from app.runs.page import PageEdit
from app.runs.transitions import is_done
from app.steps import STEPS, Step

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/runs", tags=["runs"])


class GenerateRequest(BaseModel):
    feedback: str | None = Field(None, max_length=500)
    slots: list[str] | None = None


class ReviseRequest(BaseModel):
    slot: str = MAIN_SLOT
    index: int
    request: str = Field(min_length=1, max_length=500)
    pods: list[str] = []


class SelectRequest(BaseModel):
    slot: str = MAIN_SLOT
    index: int
    edited: dict[str, Any] | None = None


class RunSummary(BaseModel):
    """내 작업 목록의 한 줄."""

    id: str
    created_at: datetime
    updated_at: datetime
    target_id: str
    persona: str
    mood: str
    product_name: str
    completed_steps: list[StepName]
    has_html: bool
    input: RunInput
    name: str | None = None
    archived: bool = False


class RunPatch(BaseModel):
    name: str | None = Field(None, max_length=100)
    archived: bool | None = None


class SaveTemplateRequest(BaseModel):
    template_id: int | None = None
    name: str | None = Field(None, max_length=100)


def _get_run(run_id: str, user: User) -> RunState:
    run = store.load_run(run_id, user.id)
    if run is None:
        raise HTTPException(404, f"실행을 찾을 수 없습니다: {run_id}")
    return run


def _get_step(step_name: str) -> Step:
    if step_name not in STEPS:
        raise HTTPException(404, f"알 수 없는 단계입니다: {step_name} (가능: {', '.join(STEP_ORDER)})")
    return STEPS[step_name]


def _log_request(run: RunState, user: User, step: str, pod: str | None, text: str, source: str) -> None:
    try:
        add_feedback(run, user.id, FeedbackIn(step=step, pod=pod, content=text[:1000]), source=source)
    except Exception:
        logger.warning("요청을 피드백으로 저장하지 못했습니다", exc_info=True)


@router.get("", response_model=list[RunSummary])
def list_runs(user: CurrentUser) -> list[RunSummary]:
    return [
        RunSummary(
            id=run.id,
            created_at=run.created_at,
            updated_at=run.updated_at,
            target_id=run.input.target_id,
            persona=run.input.persona,
            mood=run.input.mood,
            product_name=run.input.product_name,
            completed_steps=[name for name in STEP_ORDER if is_done(run, name)],
            has_html=run.html is not None,
            input=run.input,
            name=run.name,
            archived=run.archived,
        )
        for run in store.list_runs(user.id)
    ]


@router.patch("/{run_id}", response_model=RunState)
def update_run(run_id: str, body: RunPatch, user: CurrentUser) -> RunState:
    _get_run(run_id, user)
    return selection.rename(run_id, body.model_fields_set, body.name, body.archived)


@router.post("/{run_id}/template", response_model=TemplateOut)
def save_as_template(run_id: str, body: SaveTemplateRequest, user: CurrentUser) -> TemplateOut:
    """이 실행의 제품명·컬러·Pod·제품 사진을 템플릿으로 저장한다 (새로 만들기 또는 덮어쓰기)."""
    return template.save_as_template(_get_run(run_id, user), body.template_id, body.name, user.id)


@router.post("", response_model=RunState)
def create_run(run_input: RunInput, user: CurrentUser) -> RunState:
    if run_input.template_id is not None and get_template(run_input.template_id) is None:
        run_input.template_id = None
    try:
        return store.create_run(run_input, user.id)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e


@router.get("/{run_id}", response_model=RunState)
def get_run(run_id: str, user: CurrentUser) -> RunState:
    return _get_run(run_id, user)


@router.post("/{run_id}/steps/{step_name}/generate", response_model=RunState)
async def generate_step(
    run_id: str, step_name: str, user: CurrentUser, slot: str | None = None, body: GenerateRequest | None = None
) -> RunState:
    """N안 생성. 재생성도 같은 API. slot을 주면 그 슬롯(예: 이미지 단계의 Pod 하나)만 다시 만든다.
    body.feedback을 주면 사람의 수정 요청을 모든 안에 반영한다."""
    feedback = body.feedback.strip() if body and body.feedback else None
    step = _get_step(step_name)
    run = await asyncio.to_thread(_get_run, run_id, user)
    requested = body.slots if body and body.slots else None
    slots = generation.target_slots(run, step, slot, requested)
    is_requested = bool(requested) or slot is not None
    guard.check_generate_rate(user.id)
    if step_name == "image":
        guard.check_image_budget(len(slots) * settings.num_options)
    if feedback:
        pod = generation.single(slots, is_requested)
        await asyncio.to_thread(_log_request, run, user, step_name, pod, feedback, "regenerate")
    return await generation.generate(run, step, slots, is_requested, feedback)


@router.post("/{run_id}/undo", response_model=RunState)
def undo_job(run_id: str, user: CurrentUser) -> RunState:
    """마지막 다시 생성·수정 요청 전으로 되돌린다."""
    _get_run(run_id, user)
    return selection.undo(run_id)


@router.post("/{run_id}/job/cancel", response_model=RunState)
async def cancel_job(run_id: str, user: CurrentUser) -> RunState:
    """돌고 있는 생성·수정을 멈춘다. 이미지는 생성 전 안으로 되돌린다."""
    await jobs.cancel(await asyncio.to_thread(_get_run, run_id, user))
    return await asyncio.to_thread(_get_run, run_id, user)


@router.post("/{run_id}/steps/{step_name}/select", response_model=RunState)
def select_option(run_id: str, step_name: str, body: SelectRequest, user: CurrentUser) -> RunState:
    """안 하나를 선택한다. edited를 주면 그 안을 고친 내용으로 저장한다 (같은 스키마·규칙으로 검사)."""
    step = _get_step(step_name)
    _get_run(run_id, user)
    return selection.select(run_id, step, body.slot, body.index, body.edited)


@router.post("/{run_id}/steps/{step_name}/revise", response_model=RunState)
async def revise_option(run_id: str, step_name: str, body: ReviseRequest, user: CurrentUser) -> RunState:
    """고른 안의 일부를 사람의 요청대로 고친다.
    - 이미지: 그 이미지를 고친 새 안을 슬롯에 추가하고 선택한다 (원래 안은 남는다).
    - 카피: 그 안에서 지정한 Pod들(전체 포함)만 다시 쓰고, 수정본으로 선택한다."""
    step = _get_step(step_name)
    run = await asyncio.to_thread(_get_run, run_id, user)
    generation.revision_base(run, step, body.slot, body.index, body.pods)
    request = body.request.strip()
    guard.check_generate_rate(user.id)
    if step_name == "image":
        guard.check_image_budget(1)
    pod = body.slot if step_name == "image" else (body.pods[0] if len(body.pods) == 1 else None)
    await asyncio.to_thread(_log_request, run, user, step_name, pod, request, "revise")
    return await generation.revise(run, step, body.slot, body.index, body.pods, request)


@router.post("/{run_id}/steps/image/slots/{slot}/keep", response_model=RunState)
def keep_image(run_id: str, slot: str, user: CurrentUser) -> RunState:
    """앞 단계가 바뀌었다는 표시를 지운다. 사람이 지금 이미지를 그대로 쓰기로 한 경우."""
    _get_run(run_id, user)
    return selection.keep_image(run_id, slot)


@router.post("/{run_id}/render", response_model=RunState)
def render_run(run_id: str, user: CurrentUser) -> RunState:
    _get_run(run_id, user)
    return page.assemble(run_id)


PREVIEW_CSP = (
    "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; font-src 'self'; "
    "base-uri 'none'; form-action 'none'; frame-ancestors 'self'"
)


@router.get("/{run_id}/preview", response_class=HTMLResponse)
def preview_html(run_id: str, user: CurrentUser) -> HTMLResponse:
    return HTMLResponse(page.preview_html(_get_run(run_id, user)), headers={"Content-Security-Policy": PREVIEW_CSP})


@router.post("/{run_id}/page/preview", response_model=RunState)
def preview_page_edit(run_id: str, edit: PageEdit, user: CurrentUser) -> RunState:
    """고친 값을 저장하지 않고 적용해 본 실행을 돌려준다 (html = 그 시안). 확정 전에 미리 보는 데 쓴다."""
    return page.preview_edit(_get_run(run_id, user), edit)


@router.post("/{run_id}/page", response_model=RunState)
def save_page_edit(run_id: str, edit: PageEdit, user: CurrentUser) -> RunState:
    """고친 값을 확정한다. ①②③에서 고른 안이 바뀌고 시안을 다시 조립한다."""
    _get_run(run_id, user)
    return page.save_edit(run_id, edit)


@router.get("/{run_id}/download")
def download_zip(run_id: str, user: CurrentUser) -> Response:
    """최종 시안을 ZIP으로 내려받는다. 서버 없이 열리도록 이미지·폰트 주소를 ZIP 안의 상대 경로로 바꾼다."""
    run = _get_run(run_id, user)
    return Response(
        page.build_zip(run),
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="crm-{run.id}.zip"'},
    )
