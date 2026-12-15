"""이미 저장된 국내 기사의 분류를 새 기준(app/services/categorize.py)으로 다시 매긴다.

기본은 미리보기만 한다 (DB를 바꾸지 않음).
    python -m scripts.reclassify_news --days 30
바꿀 목록을 확인한 뒤 실제로 반영:
    python -m scripts.reclassify_news --days 30 --apply
'국제' 기사와 해외 뉴스(is_global=1)는 건드리지 않는다.
"""
import argparse
from collections import Counter

from sqlalchemy import bindparam, text

from app.database import engine
from app.services.categorize import classify


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--days", type=int, default=30)
    ap.add_argument("--apply", action="store_true")
    ap.add_argument("--samples", type=int, default=3, help="이동 방향마다 보여 줄 예시 제목 수")
    args = ap.parse_args()

    with engine.connect() as conn:
        cats = {r.name: r.id for r in conn.execute(text("SELECT id, name FROM categories"))}
        names = {v: k for k, v in cats.items()}
        rows = conn.execute(text("""
            SELECT n.id, n.title, LEFT(COALESCE(n.content, ''), 150) AS content, n.category_id
            FROM news n
            WHERE COALESCE(n.is_global, 0) = 0 AND n.category_id IS NOT NULL
              AND n.created_at >= NOW() - make_interval(days => :days)
        """), {"days": args.days}).fetchall()

        moves: dict[int, list[int]] = {}
        flow = Counter()
        examples: dict[tuple[str, str], list[str]] = {}
        for r in rows:
            cur = names.get(r.category_id)
            if not cur or cur == "국제":
                continue
            new = classify(r.title, r.content, cur)
            if new != cur and new in cats:
                moves.setdefault(cats[new], []).append(r.id)
                flow[(cur, new)] += 1
                ex = examples.setdefault((cur, new), [])
                if len(ex) < args.samples:
                    ex.append(r.title[:60])

        print(f"최근 {args.days}일 국내 기사 {len(rows)}건 중 {sum(flow.values())}건 분류 변경")
        for (a, b), n in flow.most_common():
            print(f"  {a} → {b}: {n}건")
            for t in examples.get((a, b), []):
                print(f"      · {t}")

        if args.apply and moves:
            for cid, ids in moves.items():
                conn.execute(text("UPDATE news SET category_id = :cid WHERE id IN :ids")
                             .bindparams(bindparam("ids", expanding=True)), {"cid": cid, "ids": ids})
            conn.commit()
            print("반영했어요.")
        elif moves:
            print("미리보기만 했어요. 반영하려면 --apply 를 붙여 다시 실행하세요.")


if __name__ == "__main__":
    main()
