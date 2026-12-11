"""로그인 계정을 만들거나 비밀번호를 바꾼다 (회원가입 화면은 없다). 비밀번호는 화면에 보이지 않게 묻는다.

    uv run python scripts/add_user.py <아이디>
"""

import getpass
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.core.auth import MIN_PASSWORD, WeakPassword, set_user  # noqa: E402
from app.core.db import init_db  # noqa: E402


def main() -> None:
    if len(sys.argv) != 2 or not sys.argv[1].strip():
        sys.exit(__doc__)
    username = sys.argv[1].strip()
    password = getpass.getpass(f"비밀번호 ({MIN_PASSWORD}자 이상): ")
    if getpass.getpass("한 번 더: ") != password:
        sys.exit("두 비밀번호가 다릅니다.")
    init_db()
    try:
        created = set_user(username, password)
    except WeakPassword as e:
        sys.exit(str(e))
    print(f"계정을 {'만들었습니다' if created else '찾아 비밀번호를 바꾸고 로그인을 모두 끊었습니다'}: {username}")


if __name__ == "__main__":
    main()
