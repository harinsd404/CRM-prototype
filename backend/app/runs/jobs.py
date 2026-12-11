import asyncio
import logging
from collections.abc import Awaitable, Callable
from datetime import datetime
from typing import Literal
from uuid import uuid4

from app.core import store
from app.core.errors import AppError, Conflict
from app.core.state import STEP_ORDER, Job, RunState, StepName, UndoPoint
from app.runs.transitions import basis, basis_changed

logger = logging.getLogger(__name__)

Change = Callable[[RunState], None]
Work = Callable[[], Awaitable[None]]


class JobFailed(Exception):
    pass


async def mutate(run_id: str, change: Change) -> RunState:
    write = asyncio.ensure_future(asyncio.to_thread(store.mutate_run, run_id, change))
    try:
        return await asyncio.shield(write)
    except asyncio.CancelledError:
        await asyncio.wait({write})
        raise


def check_basis(run: RunState) -> None:
    if basis_changed(run):
        raise JobFailed("생성·수정하는 사이 앞 단계 선택이 바뀌었습니다. 다시 생성해 주세요.")


def _undo_point(run: RunState, job: Job) -> UndoPoint | None:
    slots = run.steps[job.step].slots
    replacing = [job.slot] if job.slot else job.slots
    replaces = job.kind == "revise" or (any(s in slots for s in replacing) if replacing else bool(slots))
    if not replaces:
        return None
    return UndoPoint(
        job_id=job.id,
        kind=job.kind,
        step=job.step,
        slot=job.slot,
        steps={n: run.steps[n].model_copy(deep=True) for n in STEP_ORDER[STEP_ORDER.index(job.step) :]},
        html=run.html,
    )


class JobManager:
    def __init__(self) -> None:
        self._tasks: set[asyncio.Task] = set()
        self._running: dict[str, tuple[str, asyncio.Task | None]] = {}
        self._stopped: set[str] = set()

    async def start(
        self,
        run_id: str,
        kind: Literal["generate", "revise"],
        step_name: StepName,
        work: Work,
        *,
        slot: str | None = None,
        targets: list[str] | None = None,
        on_start: Change | None = None,
    ) -> RunState:
        job = Job(id=uuid4().hex[:8], kind=kind, step=step_name, slot=slot, slots=targets, started_at=datetime.now())

        def begin(run: RunState) -> None:
            if run.job is not None and run.job.error is None:
                raise Conflict("이 실행은 이미 생성 중입니다. 끝난 뒤 다시 시도해 주세요.")
            job.basis = basis(run, step_name)
            run.job = job
            run.undo = _undo_point(run, job)
            if on_start:
                on_start(run)

        if run_id in self._running:
            raise Conflict("이 실행은 이미 생성 중입니다. 끝난 뒤 다시 시도해 주세요.")
        self._running[run_id] = (job.id, None)
        try:
            state = await mutate(run_id, begin)
        except BaseException:
            self._release(run_id, job.id)
            raise
        task = asyncio.create_task(self._run(run_id, job, work))
        self._tasks.add(task)
        self._running[run_id] = (job.id, task)
        if job.id in self._stopped:
            task.cancel()

        def done(finished: asyncio.Task) -> None:
            self._tasks.discard(finished)
            self._release(run_id, job.id)

        task.add_done_callback(done)
        return state

    def _release(self, run_id: str, job_id: str) -> None:
        if self._running.get(run_id, (None, None))[0] == job_id:
            del self._running[run_id]

    async def _run(self, run_id: str, job: Job, work: Work) -> None:
        error: str | None = None
        try:
            await work()
        except asyncio.CancelledError:
            if job.id in self._stopped:
                self._stopped.discard(job.id)
            else:
                error = store.JOB_INTERRUPTED
            store.mutate_run(run_id, self._end(job, error, cancelled=True))
            raise
        except JobFailed as e:
            error = str(e)
        except AppError as e:
            error = e.detail
        except Exception as e:
            logger.exception("작업 실패: %s/%s", job.step, job.slot)
            error = f"작업에 실패했습니다. 다시 시도해 주세요.\n{e}"
        store.mutate_run(run_id, self._end(job, error, cancelled=False))

    @staticmethod
    def _end(job: Job, error: str | None, cancelled: bool) -> Change:
        def end(run: RunState) -> None:
            if run.job and run.job.id == job.id:
                run.job = job.model_copy(update={"error": error}) if error else None
            if (error or cancelled) and run.undo and run.undo.job_id == job.id:
                run.undo = None
            if cancelled:
                for step_state in run.steps.values():
                    for slot_state in step_state.slots.values():
                        slot_state.pending = 0

        return end

    async def cancel(self, run: RunState) -> None:
        entry = self._running.get(run.id)
        if run.job is None or run.job.error or entry is None or entry[0] != run.job.id:
            raise Conflict("멈출 작업이 없습니다.")
        job_id, task = entry
        self._stopped.add(job_id)
        if task is not None:
            task.cancel()
            await asyncio.wait({task}, timeout=10)


jobs = JobManager()
