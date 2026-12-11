"""테스트 공통 설정.

app.config는 import될 때 설정을 읽고, app.main은 import될 때 폴더·DB를 만든다.
그래서 app을 import하기 전에(이 파일이 읽힐 때) 임시 폴더와 mock 모드를 환경 변수로 지정한다.
.env에 vertex가 적혀 있어도 환경 변수가 이기므로 테스트에서 외부 모델이 호출되지 않는다.
"""

import os
import shutil
import tempfile
import time
from collections.abc import Iterator
from pathlib import Path

import pytest

_ROOT = Path(tempfile.mkdtemp(prefix="crm-test-"))
os.environ.update(
    LLM_PROVIDER="mock",
    IMAGE_PROVIDER="placeholder",
    DATA_DIR=str(_ROOT / "runs"),
    DB_PATH=str(_ROOT / "app.db"),
    UPLOAD_DIR=str(_ROOT / "uploads"),
    GENERATE_LIMIT_PER_MINUTE="100000",
    IMAGE_DAILY_LIMIT="100000",
    BASE_PATH="",
)

from fastapi.testclient import TestClient  # noqa: E402

from app.config import settings  # noqa: E402

# 위 지정이 먹지 않았다면 실제 모델을 부를 수 있으니 바로 멈춘다
assert settings.llm_provider == "mock" and settings.image_provider == "placeholder", "테스트는 mock 모드에서만 돈다"
assert settings.db_path.is_relative_to(_ROOT)

from app.core.auth import set_user  # noqa: E402
from app.core.seed import FOLD_TEMPLATE  # noqa: E402
from app.main import app  # noqa: E402

PASSWORD = "pw-1234-test"


def pytest_sessionfinish(session, exitstatus) -> None:
    shutil.rmtree(_ROOT, ignore_errors=True)


def _login(username: str) -> TestClient:
    set_user(username, PASSWORD)
    client = TestClient(app)
    r = client.post("/api/auth/login", json={"username": username, "password": PASSWORD})
    assert r.status_code == 200, r.text
    return client


@pytest.fixture
def client() -> Iterator[TestClient]:
    # with 블록 안에서 같은 이벤트 루프가 유지돼야 요청 뒤에 도는 백그라운드 작업이 끝까지 돈다
    with _login("tester") as c:
        yield c


@pytest.fixture
def other_client() -> Iterator[TestClient]:
    with _login("other") as c:
        yield c


@pytest.fixture
def anon_client() -> Iterator[TestClient]:
    with TestClient(app) as c:
        yield c


def fold_input(**overrides) -> dict:
    """seed의 Fold 템플릿으로 만든 실행 입력."""
    return {
        "persona": "출퇴근길에 영상을 많이 보는 직장인",
        "mood": "WARM",
        "product_name": FOLD_TEMPLATE["product_name"],
        "colors": FOLD_TEMPLATE["colors"],
        "pods": [{k: pod[k] for k in ("name", "key", "spec", "visual")} for pod in FOLD_TEMPLATE["pods"]],
        **overrides,
    }


def wait_job(client: TestClient, run_id: str, timeout: float = 20) -> dict:
    """백그라운드 작업이 끝날 때까지 실행을 다시 읽는다. 실패로 끝났으면 그 이유로 테스트를 실패시킨다."""
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        run = client.get(f"/api/runs/{run_id}").json()
        job = run.get("job")
        if job is None:
            return run
        assert job.get("error") is None, job["error"]
        time.sleep(0.05)
    raise AssertionError(f"작업이 {timeout}초 안에 끝나지 않았다: {run_id}")


def generate(client: TestClient, run_id: str, step: str, slot: str | None = None) -> dict:
    params = {"slot": slot} if slot else None
    r = client.post(f"/api/runs/{run_id}/steps/{step}/generate", params=params)
    assert r.status_code == 200, r.text
    return wait_job(client, run_id)


def select(client: TestClient, run_id: str, step: str, index: int = 0, slot: str = "main", **body) -> dict:
    r = client.post(f"/api/runs/{run_id}/steps/{step}/select", json={"slot": slot, "index": index, **body})
    assert r.status_code == 200, r.text
    return r.json()


def complete_run(client: TestClient) -> dict:
    """①→③ 모두 고르고 ④ 조립까지 끝낸 실행."""
    run_id = client.post("/api/runs", json=fold_input()).json()["id"]
    generate(client, run_id, "pod")
    run = select(client, run_id, "pod")
    generate(client, run_id, "copy")
    select(client, run_id, "copy")
    run = generate(client, run_id, "image")
    for pod in run["steps"]["image"]["slots"]:
        run = select(client, run_id, "image", slot=pod)
    r = client.post(f"/api/runs/{run_id}/render")
    assert r.status_code == 200, r.text
    return r.json()


@pytest.fixture(autouse=True)
def _fresh_login_limits() -> Iterator[None]:
    from app.core import login_guard

    login_guard.reset()
    yield
    login_guard.reset()
