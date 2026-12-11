import asyncio

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from app.api.auth import current_user
from app.config import settings
from app.core.domain import MAX_EXTRA_PRODUCT_IMAGES
from app.core.image_check import ImageCheck
from app.core.image_check import check_product_images as check_images
from app.core.profile import FOLD_PROFILE, ProductProfile, uses_fold_photos
from app.core.store import default_product_image
from app.core.uploads import InvalidImage, save_upload

router = APIRouter(tags=["product-images"], dependencies=[Depends(current_user)])

# 이미지 모델에 그대로 보내므로 Vertex가 받는 형식만 받는다
_UPLOAD_TYPES = {"image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp"}


class ProductImage(BaseModel):
    role: str
    label: str
    default_url: str | None  # assets/product에 기본 사진이 없으면 null


class Upload(BaseModel):
    name: str  # RunInput.product_images에 넣는 값
    url: str


@router.get("/product-images", response_model=list[ProductImage])
def list_product_images() -> list[ProductImage]:
    """Fold 기본 프로필의 사진 자리와 assets/product 기본 사진 (템플릿 없이 시작할 때의 기본값)."""
    return [
        ProductImage(
            role=role,
            label=label,
            default_url=f"/api/assets/product/{path.name}" if (path := default_product_image(role)) else None,
        )
        for role, label in FOLD_PROFILE.slot_labels().items()
    ]


class CheckRequest(BaseModel):
    product_images: dict[str, str | None] = {}
    extra_product_images: list[str] = []
    profile: ProductProfile | None = None  # 없으면 Fold 기본 프로필


@router.post("/product-images/check", response_model=ImageCheck)
def check_product_images(body: CheckRequest) -> ImageCheck:
    """입력 화면에서 고른 제품 사진의 해상도·장 수·필수 자리를 검사한다 (경고만, 막지는 않는다)."""
    return check_images(
        body.product_images,
        body.extra_product_images[:MAX_EXTRA_PRODUCT_IMAGES],
        body.profile or FOLD_PROFILE,
        uses_fold_photos(body.profile),
    )


async def _read_limited(request: Request) -> bytes:
    limit = int(settings.upload_max_mb * 1024 * 1024)
    too_large = HTTPException(413, f"사진은 {settings.upload_max_mb:g}MB 이하만 올릴 수 있습니다.")
    declared = request.headers.get("content-length", "")
    if declared.isdigit() and int(declared) > limit:
        raise too_large
    chunks: list[bytes] = []
    size = 0
    async for chunk in request.stream():
        size += len(chunk)
        if size > limit:
            raise too_large
        chunks.append(chunk)
    return b"".join(chunks)


@router.post("/uploads", response_model=Upload)
async def upload_image(request: Request) -> Upload:
    """사진 파일을 body 그대로 받는다 (multipart 의존성 없이). 형식은 파일 내용으로 확인한다."""
    content_type = request.headers.get("content-type", "").split(";")[0].strip()
    if content_type not in _UPLOAD_TYPES:
        raise HTTPException(415, "PNG, JPG, WEBP 사진만 올릴 수 있습니다.")
    data = await _read_limited(request)
    if not data:
        raise HTTPException(400, "빈 파일입니다.")
    try:
        name = await asyncio.to_thread(save_upload, data)
    except InvalidImage as e:
        raise HTTPException(415, str(e)) from e
    return Upload(name=name, url=f"/api/uploads/{name}")
