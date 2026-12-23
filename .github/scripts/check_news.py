"""배포된 사이트에서 뉴스가 실제로 나오는지 확인한다.

/health 는 DB를 쓰지 않아서 DB가 멈춰도 200을 준다. 그래서 뉴스 API를 직접 열어 본다.
문제가 있으면 종료 코드 1로 끝나고 GitHub가 실패 메일을 보낸다. (표준 라이브러리만 사용)
"""
import json
import os
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone

API = os.environ.get("API", "https://newsdeliver.onrender.com").rstrip("/")
WAKE_TRIES = int(os.environ.get("WAKE_TRIES", "24"))
WAIT = float(os.environ.get("WAIT", "10"))
MAX_AGE = timedelta(hours=24)  # 최신 기사가 이보다 오래됐으면 수집이 멈춘 것으로 본다


def get(path: str) -> tuple[int, str]:
    """(상태 코드, 본문). 연결 자체가 안 되면 상태 코드는 0."""
    try:
        with urllib.request.urlopen(API + path, timeout=60) as res:
            return res.status, res.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", "replace")
    except OSError as e:
        return 0, str(e)


def fail(message: str) -> None:
    print(f"::error title=NewsDeliver 점검 실패::{message}")
    sys.exit(1)


def wake() -> None:
    for i in range(1, WAKE_TRIES + 1):
        code, _ = get("/health")
        print(f"서버 깨우기 {i}: {code}")
        if code == 200:
            return
        time.sleep(WAIT)
    fail("서버가 깨어나지 않습니다. Render 상태를 확인하세요.")


def check(name: str, path: str) -> None:
    # 잠깐 끊긴 것일 수 있으니 3번까지 다시 확인한다
    for i in range(1, 4):
        code, body = get(path)
        print(f"{name} {i}: {code}")
        if code == 200:
            break
        if i < 3:
            time.sleep(WAIT * 2)
    else:
        fail(f"{name} API가 {code} 오류를 냅니다. Render 로그와 Neon 사용량(무료 한도)을 확인하세요.")

    try:
        items = json.loads(body)["news_items"]
        newest = max(datetime.fromisoformat(it["created_at"]) for it in items) if items else None
    except (ValueError, KeyError, TypeError) as e:
        fail(f"{name} 응답 형식이 예상과 다릅니다: {type(e).__name__}")
    if newest is None:
        fail(f"{name} 목록이 비어 있습니다.")

    if newest.tzinfo is None:  # 시간대 표시가 없는 값은 한국 시간으로 본다
        newest = newest.replace(tzinfo=timezone(timedelta(hours=9)))
    hours = (datetime.now(timezone.utc) - newest).total_seconds() / 3600
    print(f"{name} 정상 여부 확인: {len(items)}개 · 최신 기사 {hours:.1f}시간 전")
    if hours > MAX_AGE.total_seconds() / 3600:
        fail(f"{name} 최신 기사가 {hours:.0f}시간 전입니다. 뉴스 수집이 멈췄을 수 있습니다.")


if __name__ == "__main__":
    wake()
    check("국내 뉴스", "/api/v1/news?page=1")
    check("해외 뉴스", "/api/v1/global-news?page=1")
    print("NewsDeliver 정상")
