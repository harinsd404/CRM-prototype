from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse

from app.api.auth import CurrentUser
from app.core import store

router = APIRouter(tags=["files"])


@router.get("/files/{run_id}/images/{name}")
def run_image(run_id: str, name: str, user: CurrentUser) -> FileResponse:
    """생성 이미지: 실행 소유자만 읽는다. images/ 아래 이미지 파일만 내보내고 state.json 등은 막는다."""
    try:
        folder = (store.run_dir(run_id) / "images").resolve()
    except ValueError:
        raise HTTPException(404, "파일을 찾을 수 없습니다.") from None
    if store.load_run(run_id, user.id) is None:  # 남의 실행은 없는 것으로 본다
        raise HTTPException(404, "파일을 찾을 수 없습니다.")
    path = (folder / name).resolve()
    if not path.is_relative_to(folder) or path.suffix.lower() not in store.IMAGE_SUFFIXES or not path.is_file():
        raise HTTPException(404, "파일을 찾을 수 없습니다.")
    return FileResponse(path, headers={"Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff"})
