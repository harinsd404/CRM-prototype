"""실행 상태 저장: 낙관적 잠금(version), 작업 잠금(run.job), 재시작 정리."""

import threading
from datetime import datetime

import pytest
from conftest import fold_input, generate
from conftest import select as select_option
from sqlalchemy import select

from app.core import store
from app.core.db import Run, session_scope
from app.core.state import Job, RunInput, SlotState


@pytest.fixture
def run_id(client):
    return client.post("/api/runs", json=fold_input()).json()["id"]


def _version(run_id: str) -> int:
    with session_scope() as db:
        return db.scalar(select(Run.version).where(Run.id == run_id)) or 0


def _bump(run):
    slot = run.steps["pod"].slots.setdefault("main", SlotState())
    slot.pending += 1


def test_concurrent_writes_are_not_lost(run_id):
    """여러 스레드가 같은 실행을 동시에 고쳐도 덮어써 사라지는 변경이 없다."""
    threads = [threading.Thread(target=lambda: [store.mutate_run(run_id, _bump) for _ in range(15)]) for _ in range(6)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    run = store.load_run(run_id)
    assert run is not None
    assert run.steps["pod"].slots["main"].pending == 90


def test_conflict_reapplies_change(run_id):
    """읽은 뒤 다른 쓰기가 먼저 저장되면 최신 상태를 다시 읽어 change를 다시 적용한다."""
    before = _version(run_id)
    calls = 0

    def change(run):
        nonlocal calls
        calls += 1
        if calls == 1:
            store.mutate_run(run_id, lambda r: setattr(r.input, "persona", "끼어든 쓰기"))
        run.input.target_id = "P2"

    run = store.mutate_run(run_id, change)
    assert calls == 2
    assert run.input.persona == "끼어든 쓰기" and run.input.target_id == "P2"
    assert _version(run_id) == before + 2


def test_failed_change_is_not_saved(run_id):
    before = _version(run_id)

    def change(run):
        run.input.persona = "저장되면 안 됨"
        raise ValueError("거절")

    with pytest.raises(ValueError):
        store.mutate_run(run_id, change)
    assert _version(run_id) == before
    run = store.load_run(run_id)
    assert run is not None and run.input.persona != "저장되면 안 됨"


def test_conflict_gives_up(run_id, monkeypatch):
    monkeypatch.setattr(store, "_save_if_unchanged", lambda run, version: False)
    with pytest.raises(store.RunConflict):
        store.mutate_run(run_id, lambda run: None)


def test_conflict_is_409(client, run_id, monkeypatch):
    monkeypatch.setattr(store, "_save_if_unchanged", lambda run, version: False)
    r = client.patch(f"/api/runs/{run_id}", json={"persona": "x"})
    assert r.status_code == 409


def _set_job(run_id: str, pending: int = 0, **fields):
    def change(run):
        run.job = Job(id="j1", kind="generate", step="copy", started_at=datetime.now(), **fields)
        if pending:
            run.steps["pod"].slots["main"] = SlotState(pending=pending)

    store.mutate_run(run_id, change)


def test_job_in_db_blocks_new_job_and_undo(client, run_id):
    """메모리 잠금 없이 DB의 run.job만으로 막는다 (서버를 다시 켜도 같은 판단)."""
    generate(client, run_id, "pod")
    select_option(client, run_id, "pod")
    _set_job(run_id)
    assert client.post(f"/api/runs/{run_id}/steps/copy/generate").status_code == 409
    assert client.post(f"/api/runs/{run_id}/undo").status_code == 409

    store.mutate_run(run_id, lambda run: setattr(run, "job", None))
    run = generate(client, run_id, "copy")
    assert len(run["steps"]["copy"]["slots"]["main"]["options"]) == 3


def test_clear_unfinished_jobs(run_id, client):
    store.clear_unfinished_jobs()  # 앞 테스트가 남긴 작업 (같은 테스트 DB를 쓴다)
    other = client.post("/api/runs", json=fold_input()).json()["id"]
    _set_job(run_id, pending=3)
    _set_job(other, error="이미 실패한 작업")

    assert store.clear_unfinished_jobs() == 1
    run = store.load_run(run_id)
    assert run is not None and run.job is not None
    assert run.job.error == store.JOB_INTERRUPTED
    assert run.steps["pod"].slots["main"].pending == 0
    done = store.load_run(other)
    assert done is not None and done.job is not None and done.job.error == "이미 실패한 작업"
    assert store.clear_unfinished_jobs() == 0


def test_create_run_starts_at_version_zero(client):
    run = store.create_run(RunInput.model_validate(fold_input()), user_id=1)
    assert _version(run.id) == 0
