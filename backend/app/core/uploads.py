import io
from uuid import uuid4

from PIL import Image

from app.config import settings

FORMATS = {"PNG": ".png", "JPEG": ".jpg", "WEBP": ".webp"}


class InvalidImage(ValueError):
    pass


def image_suffix(data: bytes) -> str:
    try:
        with Image.open(io.BytesIO(data)) as image:
            suffix = FORMATS.get(image.format or "")
            width, height = image.size
            if suffix is None:
                raise InvalidImage("PNG, JPG, WEBP 사진만 올릴 수 있습니다.")
            if width * height > settings.upload_max_pixels:
                raise InvalidImage(f"사진이 너무 큽니다 ({width}×{height}).")
            image.load()
    except InvalidImage:
        raise
    except Exception as e:
        raise InvalidImage("이미지 파일이 아니거나 깨진 파일입니다.") from e
    return suffix


def save_upload(data: bytes) -> str:
    name = f"{uuid4().hex}{image_suffix(data)}"
    settings.upload_dir.mkdir(parents=True, exist_ok=True)
    (settings.upload_dir / name).write_bytes(data)
    return name
