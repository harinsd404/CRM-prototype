"""권한(남의 실행·파일), 로그인, 삼성닷컴 주소 제한(SSRF)."""

import asyncio

import httpx
import pytest
from conftest import complete_run

from app.steps import product_page
from app.steps.product_page import PageError, page_url


@pytest.fixture
def finished(client):
    return complete_run(client)


def test_other_user_cannot_see_run(finished, other_client):
    run_id = finished["id"]
    image_url = next(iter(finished["steps"]["image"]["slots"].values()))["options"][0]["content"]["image_url"]
    assert other_client.get(f"/api/runs/{run_id}").status_code == 404
    assert other_client.post(f"/api/runs/{run_id}/steps/pod/select", json={"index": 1}).status_code == 404
    assert other_client.post(f"/api/runs/{run_id}/steps/pod/generate").status_code == 404
    assert other_client.get(f"/api/runs/{run_id}/download").status_code == 404
    assert other_client.get(image_url).status_code == 404
    assert run_id not in [r["id"] for r in other_client.get("/api/runs").json()]


def test_files_route_only_serves_images(client, finished):
    run_id = finished["id"]
    for path in ("state.json", "html_input.json", "..%2Fhtml_input.json", "%2e%2e/html_input.json"):
        assert client.get(f"/api/files/{run_id}/images/{path}").status_code == 404, path


def test_login_required(anon_client, finished):
    run_id = finished["id"]
    assert anon_client.get("/api/runs").status_code == 401
    assert anon_client.get(f"/api/runs/{run_id}").status_code == 401
    assert anon_client.get("/api/assets/fonts/SamsungOneArabic-400.ttf").status_code == 401
    assert anon_client.get("/api/health").status_code == 200


def test_wrong_password(anon_client, client):
    r = anon_client.post("/api/auth/login", json={"username": "tester", "password": "nope"})
    assert r.status_code == 401


@pytest.mark.parametrize(
    "url",
    [
        "http://169.254.169.254/latest/meta-data/",
        "https://evil.com/sec/smartphones/x/",
        "https://www.samsung.com.evil.com/sec/smartphones/x/",
        "file:///etc/passwd",
        "https://www.samsung.com/sec/",  # 제품 하나의 페이지가 아님
    ],
)
def test_page_url_rejects(url):
    with pytest.raises(PageError):
        page_url(url)


def test_page_url_normalizes():
    assert page_url("http://samsung.com/sec/smartphones/galaxy-z-fold8?x=1") == (
        "https://www.samsung.com/sec/smartphones/galaxy-z-fold8/"
    )


def _fetch(handler, url: str):
    async def go():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as c:
            return await product_page._get(c, url, 10_000)

    return asyncio.run(go())


def test_redirect_to_other_host_is_refused():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(302, headers={"location": "http://169.254.169.254/"})

    assert _fetch(handler, "https://www.samsung.com/sec/smartphones/x/") is None


def test_redirect_within_samsung_is_followed():
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/old/":
            return httpx.Response(301, headers={"location": "https://www.samsung.com/new/"})
        return httpx.Response(200, content=b"ok")

    assert _fetch(handler, "https://www.samsung.com/old/") == ("https://www.samsung.com/new/", b"ok")
