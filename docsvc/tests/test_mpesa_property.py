"""Print any honest statement, read it back, and get exactly the rows that went in."""

from __future__ import annotations

import string
from datetime import UTC, date, datetime, timedelta

from hypothesis import given, settings
from hypothesis import strategies as st
from pdfmaker import build_statement_pdf

from parsers.money import format_cents
from parsers.mpesa import NAIROBI, parse_mpesa_pdf

WORDS = st.text(alphabet=string.ascii_letters + string.digits, min_size=1, max_size=10)


@st.composite
def honest_statements(draw: st.DrawFn) -> dict:
    count = draw(st.integers(min_value=1, max_value=12))
    balance = draw(st.integers(min_value=0, max_value=10**10))
    oldest_first = []
    for i in range(count):
        size = draw(st.integers(min_value=1, max_value=10**9))
        money_in = balance == 0 or draw(st.booleans())
        paid_in, withdrawn = (size, 0) if money_in else (0, min(size, balance))
        balance += paid_in - withdrawn
        details = " ".join(draw(st.lists(WORDS, min_size=1, max_size=16)))
        local = datetime(2024, 1, 1, 9, 0, 0, tzinfo=NAIROBI) + timedelta(days=i, seconds=i)
        oldest_first.append(
            {
                "receipt": f"QX{i:03d}ZZ{i:02d}",
                "local": local,
                "details": details,
                "paid_in": paid_in,
                "withdrawn": withdrawn,
                "balance": balance,
            }
        )
    return {
        "rows": oldest_first,
        "newest_first": draw(st.booleans()),
        "numbers": draw(st.sampled_from(["left", "right"])),
        "rows_per_page": draw(st.sampled_from([None, 3])),
        "wrap_time": draw(st.booleans()),
    }


def printed(row: dict) -> dict[str, str]:
    return {
        "receipt": row["receipt"],
        "time": row["local"].strftime("%Y-%m-%d %H:%M:%S"),
        "details": row["details"],
        "status": "Completed",
        "paid_in": format_cents(row["paid_in"]) if row["paid_in"] else "",
        "withdrawn": format_cents(row["withdrawn"]) if row["withdrawn"] else "",
        "balance": format_cents(row["balance"]),
    }


@settings(max_examples=30)  # each example draws and reads a whole PDF
@given(honest_statements())
def test_rows_that_are_printed_are_the_rows_that_are_read(statement: dict) -> None:
    rows = statement["rows"]
    as_printed = list(reversed(rows)) if statement["newest_first"] else rows

    result = parse_mpesa_pdf(
        build_statement_pdf(
            [printed(row) for row in as_printed],
            numbers=statement["numbers"],
            rows_per_page=statement["rows_per_page"],
            wrap_time=statement["wrap_time"],
        ),
        None,
    )

    assert result.skipped_rows == []
    assert result.reconciled is True
    assert result.checked_links == len(rows) - 1
    if len(rows) > 1:
        assert result.order == ("newest_first" if statement["newest_first"] else "oldest_first")
    got = [
        (
            r.row_no,
            r.receipt_no,
            r.completed_at,
            r.occurred_on,
            r.details,
            r.paid_in_cents,
            r.withdrawn_cents,
            r.balance_cents,
        )
        for r in result.rows
    ]
    want = [
        (
            position,
            row["receipt"],
            row["local"].astimezone(UTC),
            date(row["local"].year, row["local"].month, row["local"].day),
            row["details"],
            row["paid_in"],
            row["withdrawn"],
            row["balance"],
        )
        for position, row in enumerate(as_printed, start=1)
    ]
    assert got == want
