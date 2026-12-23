"""테스트 공통 준비.

뉴스레터 쿼리는 PostgreSQL 문법을 쓰므로 진짜 PostgreSQL로 테스트한다.
기본 주소는 이 컴퓨터의 newsdeliver_test DB이고 TEST_DATABASE_URL로 바꿀 수 있다.
테이블을 지웠다 만들기 때문에 이름이 _test로 끝나는 DB가 아니면 실행하지 않는다.
"""
import os
from pathlib import Path

TEST_DB = os.environ.get("TEST_DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/newsdeliver_test")
if not TEST_DB.split("?")[0].endswith("_test"):
    raise RuntimeError("테스트 DB 이름은 _test로 끝나야 해요 (실제 DB 보호)")

# .env보다 환경변수가 먼저라서 app을 불러오기 전에 바꿔 두면 실제 DB · 메일 · AI에 연결되지 않는다
os.environ["DB_URL"] = TEST_DB
os.environ["SECRET_KEY"] = "test"
os.environ["CRON_SECRET"] = "test"
for key in ("BREVO_API_KEY", "SENDGRID_API_KEY", "SMTP_USER", "SMTP_PASSWORD", "GROQ_API_KEY"):
    os.environ[key] = ""

import pytest
from sqlalchemy import text
from sqlalchemy.exc import OperationalError

from app.database import engine

SCHEMA = (Path(__file__).resolve().parent.parent / "schema_postgres.sql").read_text(encoding="utf-8")


@pytest.fixture(autouse=True)
def _clean_database():
    try:
        conn = engine.connect()
    except OperationalError:
        if os.environ.get("CI"):
            raise
        pytest.skip("테스트용 PostgreSQL이 없어서 건너뜀")
    with conn:
        conn.execute(text("DROP SCHEMA public CASCADE"))
        conn.execute(text("CREATE SCHEMA public"))
        conn.exec_driver_sql(SCHEMA)
        conn.commit()
    yield
