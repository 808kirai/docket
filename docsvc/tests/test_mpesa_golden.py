"""The hand-written statement, printed several ways. Every layout must give the same rows."""

from __future__ import annotations

import pytest
from golden import EXPECTED_ROWS, EXPECTED_SKIPPED, PASSWORD, PRINTED, SUMMARY
from pdfmaker import build_statement_pdf, encrypt

from parsers.mpesa import parse_mpesa_pdf

LAYOUTS: dict[str, dict] = {
    "plain": {},
    "numbers_right_aligned": {"numbers": "right"},
    "two_rows_a_page_header_repeats": {"rows_per_page": 2},
    "two_rows_a_page_header_only_on_first_page": {"rows_per_page": 2, "repeat_header": False},
    "time_wrapped_date_then_time": {"wrap_time": True},
    "headers_wrapped_one_word_headers_on_top": {"wrap_headers": "top"},
    "headers_wrapped_one_word_headers_on_bottom": {"wrap_headers": "bottom"},
    "headers_wrapped_and_repeated_on_every_page": {"wrap_headers": "bottom", "rows_per_page": 2},
    "no_footer": {"footer": False},
    "columns_reordered": {
        "column_order": ("time", "receipt", "status", "details", "paid_in", "withdrawn", "balance")
    },
    "columns_reversed": {
        "column_order": ("balance", "withdrawn", "paid_in", "status", "details", "time", "receipt")
    },
    "everything_at_once": {
        "numbers": "right",
        "rows_per_page": 2,
        "wrap_time": True,
        "wrap_headers": "top",
        "column_order": ("receipt", "time", "status", "details", "balance", "paid_in", "withdrawn"),
    },
}


@pytest.mark.parametrize("layout", LAYOUTS.values(), ids=LAYOUTS.keys())
def test_every_layout_gives_the_hand_typed_rows(layout: dict) -> None:
    pdf = build_statement_pdf(PRINTED, summary=SUMMARY, **layout)

    result = parse_mpesa_pdf(pdf, None)

    assert result.rows == EXPECTED_ROWS
    assert result.skipped_rows == EXPECTED_SKIPPED
    assert result.order == "newest_first"
    assert result.reconciled is True
    assert result.first_mismatch_row_no is None
    assert result.checked_links == 4
    assert result.totals_match is True


def test_oldest_first_statement_is_detected_and_reconciles() -> None:
    pdf = build_statement_pdf(list(reversed(PRINTED)), summary=SUMMARY)

    result = parse_mpesa_pdf(pdf, None)

    assert result.order == "oldest_first"
    assert result.reconciled is True
    # Row numbers follow the printed position, so the first printed row is row 1.
    assert [row.receipt_no for row in result.rows] == [
        row.receipt_no for row in reversed(EXPECTED_ROWS)
    ]
    assert [row.row_no for row in result.rows] == [1, 2, 3, 5, 6]
    assert [row.row_no for row in result.skipped_rows] == [4]


def test_withdrawals_printed_with_a_minus_sign_read_the_same() -> None:
    printed = [
        {**row, "withdrawn": f"-{row['withdrawn']}" if row["withdrawn"] else ""}
        for row in PRINTED
    ]

    result = parse_mpesa_pdf(build_statement_pdf(printed, summary=SUMMARY), None)

    assert result.rows == EXPECTED_ROWS
    assert result.reconciled is True
    assert result.totals_match is True


def test_password_protected_statement_opens_with_the_password() -> None:
    pdf = encrypt(build_statement_pdf(PRINTED, summary=SUMMARY), PASSWORD)

    result = parse_mpesa_pdf(pdf, PASSWORD)

    assert result.rows == EXPECTED_ROWS
