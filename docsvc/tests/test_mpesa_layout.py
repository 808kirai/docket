"""A statement laid out the way the real ones are: headers CENTRED over their columns, text cells
left-aligned, amounts right-aligned, a ruled grid, a wrapped Transaction / Status header, a row
whose Details wrap, one event printed as three lines with the same receipt and time, a TOTAL line
with no colon, negative withdrawals, a page number at the top and a disclaimer under the table.

Everything here is invented. The expected rows are typed by hand, never read back from the helper
that draws the PDF.
"""

from __future__ import annotations

from datetime import UTC, date, datetime

import pytest
from golden import EXPECTED_ROWS, PRINTED
from pdfmaker import build_statement_pdf

from parsers.common import StatementRow
from parsers.mpesa import parse_mpesa_pdf

# Column widths (points) in the proportions of an A4 page, with the table starting at the left
# margin: receipt and time and details left-aligned, the three money columns right-aligned.
WIDTHS = {
    "receipt": 56,
    "time": 101,
    "details": 157,
    "status": 52,
    "paid_in": 52,
    "withdrawn": 52,
    "balance": 53,
}

# As printed, newest first. Rows 2, 3 and 4 are ONE event (an overdraft transfer): the same
# receipt and the same second, printed in an order that is not balance order. In time order:
#   transfer -2,200.00 (balance -1,200.00), overdraft +1,230.00 (30.00), charge -30.00 (0.00).
PRINTED_ROWS = [
    {
        "receipt": "SKC3D4E5F6",
        "time": "2024-05-06 12:40:05",
        "details": "Funds received from - 2547***001 JOHN DOE",
        "status": "Completed",
        "paid_in": "4,500.00",
        "withdrawn": "",
        "balance": "4,500.00",
    },
    {
        "receipt": "SKB2C3D4E5",
        "time": "2024-05-06 09:15:00",
        "details": "OverDraft of Credit Party",
        "status": "Completed",
        "paid_in": "1,230.00",
        "withdrawn": "",
        "balance": "30.00",
    },
    {
        "receipt": "SKB2C3D4E5",
        "time": "2024-05-06 09:15:00",
        "details": "OverDraft Charge",
        "status": "Completed",
        "paid_in": "",
        "withdrawn": "-30.00",
        "balance": "0.00",
    },
    {
        "receipt": "SKB2C3D4E5",
        "time": "2024-05-06 09:15:00",
        "details": "Customer Transfer to - 2547***222 AMINA KAMAU WAMBUI OKELLO",
        "status": "Completed",
        "paid_in": "",
        "withdrawn": "-2,200.00",
        "balance": "-1,200.00",
    },
    {
        "receipt": "SKA1B2C3D4",
        "time": "2024-05-06 08:01:10",
        "details": "Funds received from - 2547***333 PETER NJOROGE",
        "status": "Completed",
        "paid_in": "1,000.00",
        "withdrawn": "",
        "balance": "1,000.00",
    },
]

DAY = date(2024, 5, 6)


def row(no, receipt, at, details, paid_in, withdrawn, balance, party):
    return StatementRow(
        row_no=no,
        receipt_no=receipt,
        occurred_on=DAY,
        completed_at=at,
        details=details,
        status="Completed",
        paid_in_cents=paid_in,
        withdrawn_cents=withdrawn,
        balance_cents=balance,
        counterparty=party,
    )


# Nairobi is UTC+3: 12:40:05 there is 09:40:05 UTC.
EXPECTED = [
    row(1, "SKC3D4E5F6", datetime(2024, 5, 6, 9, 40, 5, tzinfo=UTC),
        "Funds received from - 2547***001 JOHN DOE", 450_000, 0, 450_000, "2547***001 JOHN DOE"),
    row(2, "SKB2C3D4E5", datetime(2024, 5, 6, 6, 15, 0, tzinfo=UTC),
        "OverDraft of Credit Party", 123_000, 0, 3_000, None),
    row(3, "SKB2C3D4E5", datetime(2024, 5, 6, 6, 15, 0, tzinfo=UTC),
        "OverDraft Charge", 0, 3_000, 0, None),
    row(4, "SKB2C3D4E5", datetime(2024, 5, 6, 6, 15, 0, tzinfo=UTC),
        "Customer Transfer to - 2547***222 AMINA KAMAU WAMBUI OKELLO", 0, 220_000, -120_000,
        "2547***222 AMINA KAMAU WAMBUI OKELLO"),
    row(5, "SKA1B2C3D4", datetime(2024, 5, 6, 5, 1, 10, tzinfo=UTC),
        "Funds received from - 2547***333 PETER NJOROGE", 100_000, 0, 100_000,
        "2547***333 PETER NJOROGE"),
]  # fmt: skip

REAL_LAYOUT = {
    "widths": WIDTHS,
    "left": 36.0,
    "numbers": "right",
    "header_align": "centre",
    "wrap_headers": "top",  # "Transaction" over "Status"
    "summary": ("6,730.00", "2,230.00"),
    "total_label": "TOTAL",  # no colon
    "page_number_top": True,
    "disclaimer": True,
}
RULINGS = [None, "lines", "rects", "cells"]


def read(rows=PRINTED_ROWS, **layout):
    return parse_mpesa_pdf(build_statement_pdf(rows, **{**REAL_LAYOUT, **layout}), None)


@pytest.mark.parametrize("rules", RULINGS, ids=["no-rules", "lines", "rects", "cells"])
def test_centred_headers_over_left_and_right_aligned_cells_are_read(rules: str | None) -> None:
    result = read(rules=rules)

    assert result.rows == EXPECTED
    assert result.skipped_rows == []


@pytest.mark.parametrize("rules", RULINGS, ids=["no-rules", "lines", "rects", "cells"])
def test_the_overdraft_event_reconciles_and_the_totals_agree(rules: str | None) -> None:
    result = read(rules=rules)

    assert result.reconciled is True
    assert result.order == "newest_first"
    assert result.broken_row_nos == []
    assert result.checked_links == 4
    assert result.totals_match is True  # "TOTAL" with no colon is found


@pytest.mark.parametrize("rules", RULINGS, ids=["no-rules", "lines", "rects", "cells"])
@pytest.mark.parametrize("repeat_header", [True, False], ids=["header-repeats", "header-once"])
def test_a_statement_over_several_pages_is_read_with_or_without_a_repeated_header(
    rules: str | None, repeat_header: bool
) -> None:
    result = read(rules=rules, rows_per_page=2, repeat_header=repeat_header)

    assert result.rows == EXPECTED
    assert result.reconciled is True


@pytest.mark.parametrize("header_align", ["left", "centre"])
@pytest.mark.parametrize("rules", RULINGS, ids=["no-rules", "lines", "rects", "cells"])
def test_the_left_aligned_layouts_still_read_the_same_with_or_without_ruled_lines(
    header_align: str, rules: str | None
) -> None:
    # The hand-typed golden statement, drawn in the old way (left-aligned headers) and the new way.
    pdf = build_statement_pdf(PRINTED, header_align=header_align, rules=rules)

    assert parse_mpesa_pdf(pdf, None).rows == EXPECTED_ROWS


def test_a_disclaimer_under_the_table_is_not_a_row_and_does_not_stop_the_parse() -> None:
    with_it = read(rules="lines", disclaimer=True)
    without_it = read(rules="lines", disclaimer=False)

    assert with_it.rows == without_it.rows == EXPECTED


def test_a_wrong_balance_on_an_ordinary_row_in_this_layout_is_still_flagged() -> None:
    tampered = [{**r, "balance": "4,501.00"} if i == 0 else r for i, r in enumerate(PRINTED_ROWS)]

    result = read(tampered, rules="cells")

    assert result.reconciled is False
    assert result.broken_row_nos == [1]
