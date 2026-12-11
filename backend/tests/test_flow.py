"""mock 모드 API 전체 흐름과 단계 전이 규칙."""

import asyncio
import io
import threading
import time
import zipfile

import pytest
from conftest import complete_run, fold_input, generate, select, wait_job

from app.steps import STEPS


def test_full_flow_mock(client):
    run = complete_run(client)
    run_id = run["id"]
    pods = [p["name"] for p in fold_input()["pods"]]

    assert run["html"] and "<html" in run["html"].lower()
    assert set(run["steps"]["image"]["slots"]) == set(pods)
    for step in ("pod", "copy"):
        slot = run["steps"][step]["slots"]["main"]
        assert len(slot["options"]) == 3 and slot["selected"] == 0

    # 시안에 쓰인 이미지는 소유자만 받을 수 있는 주소로 나온다
    image_url = next(iter(run["steps"]["image"]["slots"].values()))["options"][0]["content"]["image_url"]
    assert image_url.startswith(f"/api/files/{run_id}/images/")
    assert client.get(image_url).status_code == 200

    r = client.get(f"/api/runs/{run_id}/download")
    assert r.status_code == 200
    with zipfile.ZipFile(io.BytesIO(r.content)) as zf:
        names = zf.namelist()
        html = zf.read("index.html").decode()
    assert "index.html" in names and any(n.startswith("images/") for n in names)
    assert "/api/" not in html  # 서버 없이 열려야 한다

    listed = client.get("/api/runs").json()
    assert run_id in [r["id"] for r in listed]


def test_generate_needs_previous_selection(client):
    run_id = client.post("/api/runs", json=fold_input()).json()["id"]
    r = client.post(f"/api/runs/{run_id}/steps/copy/generate")
    assert r.status_code == 400
    generate(client, run_id, "pod")
    r = client.post(f"/api/runs/{run_id}/steps/copy/generate")
    assert r.status_code == 400  # 생성만 하고 고르지 않았다
    wait_job(client, run_id)


def test_regenerate_resets_later_steps(client):
    run = complete_run(client)
    run_id = run["id"]
    run = generate(client, run_id, "pod")
    assert run["steps"]["copy"]["slots"] == {}
    assert run["steps"]["image"]["slots"] == {}
    assert run["html"] is None
    assert run["steps"]["pod"]["slots"]["main"]["selected"] is None


def test_select_keeps_later_steps_and_marks_changed_copy(client):
    run = complete_run(client)
    run_id = run["id"]
    copy = run["steps"]["copy"]["slots"]["main"]["options"][0]["content"]
    changed_pod = copy["pods"][0]["pod"]
    edited = {**copy, "pods": [{**copy["pods"][0], "headline": "새로 고친 헤드카피"}, *copy["pods"][1:]]}

    run = select(client, run_id, "copy", index=0, edited=edited)
    assert run["html"] is not None  # 이미 조립한 시안은 다시 조립된다
    stale = run["steps"]["image"]["slots"][changed_pod]["stale"]
    assert any("카피가 바뀌었습니다" in note for note in stale)
    others = [p["pod"] for p in copy["pods"][1:]]
    assert all(not run["steps"]["image"]["slots"][p]["stale"] for p in others)

    run = client.post(f"/api/runs/{run_id}/steps/image/slots/{changed_pod}/keep").json()
    assert run["steps"]["image"]["slots"][changed_pod]["stale"] == []


def test_select_out_of_range(client):
    run_id = client.post("/api/runs", json=fold_input()).json()["id"]
    generate(client, run_id, "pod")
    r = client.post(f"/api/runs/{run_id}/steps/pod/select", json={"index": 3})
    assert r.status_code == 400


def test_run_input_needs_some_spec(client):
    pods = [{**p, "spec": ""} for p in fold_input()["pods"]]
    r = client.post("/api/runs", json=fold_input(pods=pods))
    assert r.status_code == 422


@pytest.fixture
def held_copy(monkeypatch):
    """카피 생성을 release.set() 할 때까지 붙잡아 둔다."""
    release = threading.Event()
    original = STEPS["copy"].generate

    async def slow(run, slots, feedback=None, on_option=None):
        while not release.is_set():
            await asyncio.sleep(0.02)
        return await original(run, slots, feedback, on_option)

    monkeypatch.setattr(STEPS["copy"], "generate", slow)
    yield release
    release.set()


def test_busy_run_blocks_earlier_selection(client, held_copy):
    run_id = client.post("/api/runs", json=fold_input()).json()["id"]
    generate(client, run_id, "pod")
    select(client, run_id, "pod")
    assert client.post(f"/api/runs/{run_id}/steps/copy/generate").status_code == 200

    # 카피를 만드는 동안 ① 선택을 바꾸거나 다시 생성하면 막는다
    assert client.post(f"/api/runs/{run_id}/steps/pod/select", json={"index": 1}).status_code == 409
    assert client.post(f"/api/runs/{run_id}/steps/copy/generate").status_code == 409

    held_copy.set()
    run = wait_job(client, run_id)
    assert len(run["steps"]["copy"]["slots"]["main"]["options"]) == 3
    assert select(client, run_id, "pod", index=1)["steps"]["pod"]["slots"]["main"]["selected"] == 1


def test_changed_basis_discards_result(client, held_copy):
    """작업 중 앞 단계 선택이 (API를 거치지 않고) 바뀌면 결과를 저장하지 않는다."""
    from app.core import store

    run_id = client.post("/api/runs", json=fold_input()).json()["id"]
    generate(client, run_id, "pod")
    select(client, run_id, "pod")
    assert client.post(f"/api/runs/{run_id}/steps/copy/generate").status_code == 200

    def change(run):
        run.steps["pod"].slots["main"].selected = 2

    store.mutate_run(run_id, change)
    held_copy.set()

    deadline = time.monotonic() + 10
    while (job := client.get(f"/api/runs/{run_id}").json()["job"]) and job.get("error") is None:
        assert time.monotonic() < deadline
        time.sleep(0.05)
    assert job is not None and "앞 단계 선택이 바뀌었습니다" in job["error"]
    assert client.get(f"/api/runs/{run_id}").json()["steps"]["copy"]["slots"] == {}


def test_generate_image_slots_in_one_job(client):
    run_id = client.post("/api/runs", json=fold_input()).json()["id"]
    generate(client, run_id, "pod")
    run = select(client, run_id, "pod")
    order = [item["pod"] for item in run["steps"]["pod"]["slots"]["main"]["options"][0]["content"]["items"]]
    generate(client, run_id, "copy")
    select(client, run_id, "copy")

    r = client.post(f"/api/runs/{run_id}/steps/image/generate", json={"slots": order[:2]})
    assert r.status_code == 200, r.text
    assert r.json()["job"]["slot"] is None
    assert r.json()["job"]["slots"] == order[:2]
    run = wait_job(client, run_id)
    assert set(run["steps"]["image"]["slots"]) == set(order[:2])

    r = client.post(f"/api/runs/{run_id}/steps/image/generate", json={"slots": order[2:]})
    assert r.json()["undo"] is None
    run = wait_job(client, run_id)
    assert set(run["steps"]["image"]["slots"]) == set(order)

    r = client.post(f"/api/runs/{run_id}/steps/image/generate", json={})
    assert r.json()["undo"]["step"] == "image"
    wait_job(client, run_id)

    r = client.post(f"/api/runs/{run_id}/steps/image/generate", json={"slots": ["없는 Pod"]})
    assert r.status_code == 400
    r = client.post(f"/api/runs/{run_id}/steps/copy/generate", json={"slots": ["main", "other"]})
    assert r.status_code == 400


def test_openapi_types_steps(client):
    schemas = client.get("/openapi.json").json()["components"]["schemas"]
    assert schemas["RunState"]["properties"]["steps"] == {"$ref": "#/components/schemas/RunSteps"}
    assert set(schemas["RunSteps"]["properties"]) == {"pod", "copy", "image"}
    assert "html" in schemas["RunState"]["required"]
    assert "target_scene" not in schemas["PodCopy"]["required"]


def test_revise_copy_and_image_then_undo(client):
    run = complete_run(client)
    run_id = run["id"]
    pod = run["steps"]["copy"]["slots"]["main"]["options"][0]["content"]["pods"][0]["pod"]

    r = client.post(f"/api/runs/{run_id}/steps/copy/revise", json={"index": 0, "request": "더 짧게", "pods": [pod]})
    assert r.status_code == 200, r.text
    run = wait_job(client, run_id)
    edited = run["steps"]["copy"]["slots"]["main"]["edited"]
    assert edited["content"]["pods"][0]["headline"].startswith("[수정]")
    assert run["steps"]["image"]["slots"][pod]["stale"]
    assert run["html"]

    undone = client.post(f"/api/runs/{run_id}/undo").json()
    assert undone["steps"]["copy"]["slots"]["main"]["edited"] is None
    assert client.post(f"/api/runs/{run_id}/undo").status_code == 409

    before = len(run["steps"]["image"]["slots"][pod]["options"])
    r = client.post(f"/api/runs/{run_id}/steps/image/revise", json={"slot": pod, "index": 0, "request": "더 밝게"})
    assert r.status_code == 200, r.text
    image = wait_job(client, run_id)["steps"]["image"]["slots"][pod]
    assert len(image["options"]) == before + 1 and image["selected"] == before


def test_revise_rejects_bad_targets(client):
    run_id = complete_run(client)["id"]
    r = client.post(f"/api/runs/{run_id}/steps/copy/revise", json={"index": 0, "request": "x", "pods": []})
    assert r.status_code == 400 and "pods" in r.json()["detail"]
    r = client.post(f"/api/runs/{run_id}/steps/copy/revise", json={"index": 0, "request": "x", "pods": ["없는 Pod"]})
    assert r.status_code == 400
    r = client.post(f"/api/runs/{run_id}/steps/pod/revise", json={"index": 0, "request": "x"})
    assert r.status_code == 400
    r = client.post(f"/api/runs/{run_id}/steps/image/revise", json={"slot": "없는 Pod", "index": 0, "request": "x"})
    assert r.status_code == 400


def test_page_edit_preview_and_save(client):
    run = complete_run(client)
    run_id = run["id"]
    pods = run["steps"]["copy"]["slots"]["main"]["options"][0]["content"]["pods"]
    edit = {"copy": {pods[0]["pod"]: {"headline": "새 헤드카피", "body": pods[0]["body"]}}}

    preview = client.post(f"/api/runs/{run_id}/page/preview", json=edit)
    assert preview.status_code == 200, preview.text
    assert "새 헤드카피" in preview.json()["html"]
    assert "새 헤드카피" not in client.get(f"/api/runs/{run_id}").json()["html"]

    saved = client.post(f"/api/runs/{run_id}/page", json=edit).json()
    assert "새 헤드카피" in saved["html"]
    assert saved["steps"]["copy"]["slots"]["main"]["edited"]["content"]["pods"][0]["headline"] == "새 헤드카피"

    r = client.post(f"/api/runs/{run_id}/page", json={"copy": {"없는 Pod": {"headline": "a", "body": "b"}}})
    assert r.status_code == 400


def test_save_run_as_template(client):
    run_id = complete_run(client)["id"]
    assert client.post(f"/api/runs/{run_id}/template", json={}).status_code == 400
    r = client.post(f"/api/runs/{run_id}/template", json={"name": "흐름 테스트 템플릿"})
    assert r.status_code == 200, r.text
    template_id = r.json()["id"]
    assert client.get(f"/api/runs/{run_id}").json()["input"]["template_id"] == template_id
    assert client.post(f"/api/runs/{run_id}/template", json={"name": "흐름 테스트 템플릿"}).status_code == 409


def test_cancel_job(client, held_copy):
    run_id = client.post("/api/runs", json=fold_input()).json()["id"]
    assert client.post(f"/api/runs/{run_id}/job/cancel").status_code == 409
    generate(client, run_id, "pod")
    select(client, run_id, "pod")
    assert client.post(f"/api/runs/{run_id}/steps/copy/generate").status_code == 200

    r = client.post(f"/api/runs/{run_id}/job/cancel")
    assert r.status_code == 200, r.text
    run = client.get(f"/api/runs/{run_id}").json()
    assert run["job"] is None
    assert run["steps"]["copy"]["slots"] == {}
