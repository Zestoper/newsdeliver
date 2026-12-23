"""같은 뉴스레터가 두 번 나가지 않는지 확인한다. (메일은 가짜 발송기로 바꿔 실제로 보내지 않음)"""
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from threading import Barrier

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

import app.main as main
from app.auth import require_admin
from app.database import engine
from app.routers import admin_api, jobs


def run(sql: str, **params):
    with engine.begin() as conn:
        return conn.execute(text(sql), params)


def add_news(*titles: str, category: str = "IT") -> None:
    for title in titles:
        run("INSERT INTO news (title, content, status, category_id, ai_summary) "
            "SELECT :t, '본문', 'published', id, '요약' FROM categories WHERE name = :c", t=title, c=category)


def subscribe(email: str, *categories: str, user: str | None = None) -> None:
    user = user or email.split("@")[0]
    run("INSERT INTO news_users (id, name) VALUES (:u, :u) ON CONFLICT DO NOTHING", u=user)
    run("INSERT INTO subscriptions (user_id, email, is_verified) VALUES (:u, :e, 1)", u=user, e=email)
    for name in categories:
        run("INSERT INTO category_subscriptions (user_id, category_id) "
            "SELECT :u, id FROM categories WHERE name = :c ON CONFLICT DO NOTHING", u=user, c=name)


@pytest.fixture
def outbox(monkeypatch):
    """보낸 메일 목록. fail에 넣은 주소로는 발송이 실패한다."""
    class Outbox(list):
        fail: set[str] = set()

    sent = Outbox()

    def _send(items, base_url=""):
        time.sleep(0.2)  # 실제 발송처럼 시간이 걸려야 겹치는 상황이 생긴다
        results = []
        for item in items:
            ok = item["email"] not in sent.fail
            if ok:
                sent.append((item["email"], sorted(a["title"] for a in item["articles"])))
            results.append(ok)
        return results

    monkeypatch.setattr(admin_api, "send_newsletters_batch", _send)
    monkeypatch.setattr(main, "_fetch_news_job", lambda: None)
    return sent


def at_once(n: int, call) -> list:
    barrier = Barrier(n)

    def _one(_):
        barrier.wait()
        return call()

    with ThreadPoolExecutor(n) as pool:
        return list(pool.map(_one, range(n)))


def wait_until_done() -> None:
    time.sleep(0.1)
    for _ in range(100):
        if not admin_api._newsletter_status["running"]:
            break
        time.sleep(0.05)
    time.sleep(0.3)


def test_sent_article_is_not_sent_again(outbox):
    subscribe("a@test.com", "IT")
    add_news("기사1", "기사2")
    admin_api.run_newsletter_job()
    add_news("기사3")
    admin_api.run_newsletter_job()
    assert outbox == [("a@test.com", ["기사1", "기사2"]), ("a@test.com", ["기사3"])]


def test_failed_mail_is_sent_next_time(outbox):
    subscribe("a@test.com", "IT")
    subscribe("b@test.com", "IT")
    add_news("기사1")
    outbox.fail = {"b@test.com"}
    admin_api.run_newsletter_job()
    assert outbox == [("a@test.com", ["기사1"])]

    outbox.fail = set()
    outbox.clear()
    add_news("기사2")
    admin_api.run_newsletter_job()
    assert sorted(outbox) == [("a@test.com", ["기사2"]), ("b@test.com", ["기사1", "기사2"])]


def test_two_subscriptions_with_same_email_get_one_mail(outbox):
    """같은 메일 주소로 두 번 구독돼 있어도 카테고리마다 한 통만 간다."""
    subscribe("a@test.com", "IT", user="kakao")
    subscribe("a@test.com", "IT", user="google")
    subscribe("a@test.com", "IT", user="google")
    add_news("기사1")
    admin_api.run_newsletter_job()
    assert outbox == [("a@test.com", ["기사1"])]


def test_send_button_pressed_at_once_sends_once(outbox, monkeypatch):
    monkeypatch.setitem(main.app.dependency_overrides, require_admin, lambda: {"id": "admin", "role": "admin"})
    subscribe("a@test.com", "IT")
    add_news("기사1")
    http = TestClient(main.app)

    answers = at_once(5, lambda: http.post("/api/admin/send-newsletter").json()["success"])
    wait_until_done()

    assert sorted(answers) == [False] * 4 + [True]
    assert len(outbox) == 1


def test_schedule_and_button_at_once_send_once(outbox):
    subscribe("a@test.com", "IT")
    add_news("기사1")
    at_once(2, admin_api.run_newsletter_job)
    assert len(outbox) == 1


def test_can_send_again_after_error(outbox, monkeypatch):
    """발송 중 오류가 나도 '발송 중' 상태로 멈춰 있지 않는다."""
    subscribe("a@test.com", "IT")
    add_news("기사1")
    with monkeypatch.context() as m:
        m.setattr(admin_api, "summarize_articles", lambda items: 1 / 0)
        assert admin_api.run_newsletter_job()["success"] is False
    assert admin_api.run_newsletter_job()["success"] is True
    assert len(outbox) == 1


def test_server_waking_up_many_times_sends_once_per_slot(outbox, monkeypatch):
    subscribe("a@test.com", "IT")
    add_news("기사1")
    monkeypatch.setattr(jobs, "_due_newsletter_key", lambda now: "newsletter:2026-01-01-0730")
    for _ in range(3):
        jobs.run_due_jobs("startup")
    assert len(outbox) == 1

    add_news("기사2")
    monkeypatch.setattr(jobs, "_due_newsletter_key", lambda now: "newsletter:2026-01-01-1830")
    jobs.run_due_jobs("cron")
    assert outbox[1:] == [("a@test.com", ["기사2"])]


def test_only_one_server_claims_a_slot():
    jobs._claim("준비")  # job_state 테이블을 먼저 만든다
    assert sorted(at_once(8, lambda: jobs._claim("newsletter:slot"))) == [False] * 7 + [True]


@pytest.mark.parametrize("hour, minute, key", [
    (7, 29, None),
    (7, 30, "newsletter:2026-01-01-0730"),
    (10, 29, "newsletter:2026-01-01-0730"),  # 3시간 안에 깨어나면 늦게라도 보낸다
    (10, 30, None),
    (18, 30, "newsletter:2026-01-01-1830"),
    (23, 0, None),
])
def test_newsletter_slot(hour, minute, key):
    assert jobs._due_newsletter_key(datetime(2026, 1, 1, hour, minute, tzinfo=jobs.KST)) == key
