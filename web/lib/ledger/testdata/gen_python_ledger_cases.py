"""Writes the agreement fixture: the Python rule (docsvc/parsers/ledger.to_ledger_rows) run on synthetic rows.

Read-only on docsvc: it imports the rule and prints JSON. Run from the docsvc folder.
"""
import json
import random
import sys
from datetime import date, timedelta

sys.path.insert(0, ".")
from parsers.common import StatementRow  # noqa: E402
from parsers.ledger import DIRECTIONS, to_ledger_rows  # noqa: E402

OUT = sys.argv[1]
rng = random.Random(20261207)


def row(row_no, occurred_on, paid, withdrawn):
    return {
        "row_no": row_no,
        "occurred_on": occurred_on,
        "paid_in_cents": paid,
        "withdrawn_cents": withdrawn,
    }


def to_model(r):
    return StatementRow(
        row_no=r["row_no"],
        receipt_no=None,
        occurred_on=date.fromisoformat(r["occurred_on"]),
        completed_at=None,
        details="synthetic",
        status="Completed",
        paid_in_cents=r["paid_in_cents"],
        withdrawn_cents=r["withdrawn_cents"],
        balance_cents=None,
        counterparty=None,
    )


def run(rows, directions):
    try:
        out = to_ledger_rows([to_model(r) for r in rows], directions)
    except Exception as exc:  # InvalidLedgerRow
        return {"error_row_no": getattr(exc, "row_no", None)}
    return {
        "ok": [
            {
                "occurred_on": x.occurred_on.isoformat(),
                "amount_cents": x.amount_cents,
                "direction": x.direction,
                "row_no": x.row_no,
            }
            for x in out
        ]
    }


base_day = date(2026, 12, 1)
cases = []

# Hand-written: the rules, one at a time.
rows3 = [row(1, "2026-12-01", 450000, 0), row(2, "2026-12-02", 0, 20000), row(3, "2026-12-03", 1, 0)]
cases.append({"name": "all three, paid in and withdrawn", "rows": rows3,
              "directions": {"1": "client_to_advocate", "2": "advocate_to_client", "3": "third_party_to_advocate"}})
cases.append({"name": "one row, in row order", "rows": rows3, "directions": {"3": "client_to_advocate", "1": "advocate_to_client"}})
cases.append({"name": "no rows picked", "rows": rows3, "directions": {}})
cases.append({"name": "unknown row number", "rows": rows3, "directions": {"9": "client_to_advocate"}})
cases.append({"name": "unknown direction", "rows": rows3, "directions": {"1": "cash_to_moon"}})
cases.append({"name": "both columns filled", "rows": [row(1, "2026-12-01", 5, 5)], "directions": {"1": "client_to_advocate"}})
cases.append({"name": "neither column filled", "rows": [row(1, "2026-12-01", 0, 0)], "directions": {"1": "client_to_advocate"}})
cases.append({"name": "row number zero", "rows": rows3, "directions": {"0": "client_to_advocate"}})
cases.append({"name": "negative row number", "rows": rows3, "directions": {"-4": "client_to_advocate"}})
cases.append({"name": "a bad row is refused even when another is fine",
              "rows": [row(1, "2026-12-01", 5, 0), row(2, "2026-12-02", 0, 0)],
              "directions": {"1": "client_to_advocate", "2": "advocate_to_client"}})
cases.append({"name": "the same row twice (duplicate row numbers in the statement)",
              "rows": [row(1, "2026-12-01", 5, 0), row(1, "2026-12-02", 0, 7)],
              "directions": {"1": "client_to_advocate"}})
cases.append({"name": "largest allowed amount", "rows": [row(1, "2026-12-01", 9007199254740991, 0)],
              "directions": {"1": "advocate_to_third_party"}})

# Seeded random cases: mostly good, some broken on purpose.
dirs = list(DIRECTIONS)
for n in range(60):
    count = rng.randint(1, 8)
    rows = []
    for i in range(1, count + 1):
        day = base_day + timedelta(days=rng.randint(0, 27))
        kind = rng.random()
        if kind < 0.45:
            paid, withdrawn = rng.randint(1, 99_999_999), 0
        elif kind < 0.9:
            paid, withdrawn = 0, rng.randint(1, 99_999_999)
        elif kind < 0.95:
            paid, withdrawn = rng.randint(1, 5), rng.randint(1, 5)  # both
        else:
            paid, withdrawn = 0, 0  # neither
        rows.append(row(i, day.isoformat(), paid, withdrawn))
    picked = rng.sample(range(1, count + 2), rng.randint(0, count))  # may include an unknown row
    directions = {str(n_): rng.choice(dirs) for n_ in picked}
    if rng.random() < 0.05 and directions:
        directions[next(iter(directions))] = "not_a_direction"
    cases.append({"name": f"random {n}", "rows": rows, "directions": directions})

for case in cases:
    case["expected"] = run(case["rows"], {int(k): v for k, v in case["directions"].items()})

with open(OUT, "w", encoding="utf-8") as handle:
    json.dump({"source": "docsvc/parsers/ledger.py to_ledger_rows", "cases": cases}, handle, indent=2, ensure_ascii=False)
    handle.write("\n")
print(f"wrote {len(cases)} cases")
