import json
import os
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

_scratch = Path(tempfile.mkdtemp(prefix="crm-openapi-"))
os.environ.update(
    DB_PATH=str(_scratch / "app.db"),
    DATA_DIR=str(_scratch / "data"),
    UPLOAD_DIR=str(_scratch / "uploads"),
    LLM_PROVIDER="mock",
    IMAGE_PROVIDER="placeholder",
)

from app.main import app  # noqa: E402

TARGET = Path(__file__).resolve().parents[2] / "web" / "openapi.json"


def main() -> int:
    text = json.dumps(app.openapi(), ensure_ascii=False, indent=2) + "\n"
    if "--check" in sys.argv:
        if not TARGET.exists() or TARGET.read_text() != text:
            print(f"{TARGET}가 백엔드 스키마와 다릅니다. scripts/export_openapi.py를 돌리고 cd web && pnpm api 하세요.")
            return 1
        return 0
    TARGET.write_text(text)
    print(f"저장: {TARGET}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
