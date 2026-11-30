"""Bank statement parser (WP4). Golden tests first: expected rows are typed by hand.

The parser reads one layout: Date | Value date | Description | Reference | Debit | Credit | Balance.
Rules under test: occurred_on is the transaction Date (not the Value date), completed_at is None
(the bank prints no time, so none is invented), status is None, Debit becomes withdrawn_cents,
Credit becomes paid_in_cents, and a Cr/Dr suffix gives a signed balance_cents.
"""

import json
from datetime import date
from typing import Any

import pytest
from golden_bank import (
    GOLDEN_CLOSING_CENTS,
    GOLDEN_OPENING_CENTS,
    GOLDEN_ROWS,
    GOLDEN_STATEMENT_ID,
    bank_row,
)

from generators import DEFAULT_SEED
from generators.bank import build_bank
from generators.generate import BANK_COUNT
from generators.mpesa import build_mpesa
from parsers.bank import parse_bank_pdf, parse_bank_tables
from parsers.errors import DocsvcError

HEADER = ["Date", "Value date", "Description", "Reference", "Debit", "Credit", "Balance"]


def build(number: int) -> tuple[bytes, dict[str, Any]]:
    pdf, truth = build_bank(DEFAULT_SEED, number)
    return pdf.data, json.loads(json.dumps(truth))


# ---------------------------------------------------------------- golden: one real PDF


def test_golden_statement_parses_to_the_hand_typed_rows():
    data, truth = build(0)
    assert truth["id"] == GOLDEN_STATEMENT_ID
    assert truth["opening_balance_cents"] == GOLDEN_OPENING_CENTS  # guards against generator drift
    assert truth["closing_balance_cents"] == GOLDEN_CLOSING_CENTS

    result = parse_bank_pdf(data, truth["password"])

    assert list(result.rows) == GOLDEN_ROWS
    assert result.reconciled is True
    assert result.first_mismatch_row_no is None
    assert result.broken_row_nos == []
    assert result.totals_match is True  # opening + credits - debits = closing
    assert result.order == "oldest_first"
    # 9 links between the 10 rows, plus the link from the opening line to row 1.
    assert result.checked_links == len(GOLDEN_ROWS)
    # skipped_rows holds rows that did not move money. Every bank line did, and the opening and
    # closing lines are not rows at all.
    assert result.skipped_rows == []


def test_golden_rows_follow_the_bank_rules():
    data, truth = build(0)
    for row in parse_bank_pdf(data, truth["password"]).rows:
        assert row.completed_at is None, "the bank prints no time, so none may be invented"
        assert row.status is None
        assert row.counterparty is None
        assert (row.paid_in_cents > 0) != (row.withdrawn_cents > 0)


# ---------------------------------------------------------------- golden: hand-written cells

# Two pages of cells as a table reader gives them: empty cells are "" or None, long text has "\n".
CLEAN_TABLES = [
    [
        HEADER,
        ["02-Mar-2026", None, "Balance brought forward", None, None, None, "1,000.00 Cr"],
        ["02-Mar-2026", "03-Mar-2026", "CASH DEPOSIT AT BRANCH\nDEPOSITOR MBOLIZA NDEMU",
         "SYQYV72TF3G3", "0.00", "38,776.25", "39,776.25 Cr"],
        ["04-Mar-2026", "06-Mar-2026", "BILL PAYMENT SAMPLE CHAMBI\nPOWER CO ACC 76194699",
         "SYRXEAPFK538", "40,000.00", "", "223.75 Dr"],
    ],
    [  # page 2: the header row is printed again
        HEADER,
        ["06-Mar-2026", "07-Mar-2026", "SALARY CREDIT", None, None, "1,000.00", "776.25 Cr"],
        ["12-Mar-2026", "", "Balance carried forward", "", "", "", "776.25 Cr"],
    ],
]  # fmt: skip
CLEAN_EXPECTED = [
    bank_row(1, "SYQYV72TF3G3", date(2026, 3, 2),
             "CASH DEPOSIT AT BRANCH DEPOSITOR MBOLIZA NDEMU",
             paid_in=3_877_625, balance=3_977_625),
    bank_row(2, "SYRXEAPFK538", date(2026, 3, 4),
             "BILL PAYMENT SAMPLE CHAMBI POWER CO ACC 76194699",
             withdrawn=4_000_000, balance=-22_375),
    bank_row(3, None, date(2026, 3, 6),
             "SALARY CREDIT",
             paid_in=100_000, balance=77_625),
]  # fmt: skip


def test_cells_with_cr_dr_zero_cells_multi_line_text_and_a_repeated_header():
    result = parse_bank_tables(CLEAN_TABLES)
    assert list(result.rows) == CLEAN_EXPECTED
    assert result.reconciled is True
    assert result.totals_match is True


def test_the_value_date_is_never_used_as_the_transaction_date():
    result = parse_bank_tables(CLEAN_TABLES)
    assert [row.occurred_on for row in result.rows] == [
        date(2026, 3, 2), date(2026, 3, 4), date(2026, 3, 6),
    ]  # fmt: skip


def test_a_changed_balance_is_reported_not_hidden():
    tables = json.loads(json.dumps(CLEAN_TABLES))
    tables[0][3][6] = "223.00 Dr"  # was 223.75 Dr
    result = parse_bank_tables(tables)
    assert result.reconciled is False
    assert result.first_mismatch_row_no == 2
    assert result.broken_row_nos == [2, 3]  # into row 2 and out of it
    assert result.totals_match is True, "opening, credits and debits still match the closing line"
    assert result.rows[1].balance_cents == -22_300, "the printed number is kept as printed"


def test_totals_that_do_not_match_the_closing_line_are_reported():
    tables = json.loads(json.dumps(CLEAN_TABLES))
    tables[1][2][6] = "777.25 Cr"  # closing line no longer equals opening + credits - debits
    assert parse_bank_tables(tables).totals_match is False


def test_a_wrong_first_balance_is_caught_against_the_opening_line():
    # reconcile() only checks links between rows, so opening -> row 1 needs its own check.
    tables = json.loads(json.dumps(CLEAN_TABLES))
    tables[0][2][6] = "39,777.25 Cr"  # was 39,776.25 Cr
    result = parse_bank_tables(tables)
    assert result.reconciled is False
    assert result.first_mismatch_row_no == 1
    assert result.broken_row_nos == [1, 2]  # opening -> row 1, row 1 -> row 2
    assert result.totals_match is True


def test_a_last_balance_that_differs_from_the_closing_line_is_caught():
    # Same for last row -> closing line: the sum still works, but the printed balances disagree.
    tables = json.loads(json.dumps(CLEAN_TABLES))
    tables[1][1][6] = "776.00 Cr"  # was 776.25 Cr; the closing line still says 776.25 Cr
    result = parse_bank_tables(tables)
    assert result.reconciled is False
    assert result.first_mismatch_row_no == 3
    assert result.broken_row_nos == [3]
    assert result.totals_match is False


# The same three transactions printed newest first: the closing line is on top, the opening line
# is at the bottom, and row numbers follow the printed order.
NEWEST_FIRST_TABLES = [
    [
        HEADER,
        ["12-Mar-2026", "", "Balance carried forward", "", "", "", "776.25 Cr"],
        ["06-Mar-2026", "07-Mar-2026", "SALARY CREDIT", None, None, "1,000.00", "776.25 Cr"],
        ["04-Mar-2026", "06-Mar-2026", "BILL PAYMENT SAMPLE CHAMBI\nPOWER CO ACC 76194699",
         "SYRXEAPFK538", "40,000.00", "", "223.75 Dr"],
        ["02-Mar-2026", "03-Mar-2026", "CASH DEPOSIT AT BRANCH\nDEPOSITOR MBOLIZA NDEMU",
         "SYQYV72TF3G3", "0.00", "38,776.25", "39,776.25 Cr"],
        ["02-Mar-2026", None, "Balance brought forward", None, None, None, "1,000.00 Cr"],
    ]
]  # fmt: skip


def test_a_newest_first_statement_is_read_and_checked_against_its_opening_and_closing_lines():
    result = parse_bank_tables(NEWEST_FIRST_TABLES)
    assert list(result.rows) == [
        bank_row(1, None, date(2026, 3, 6), "SALARY CREDIT", paid_in=100_000, balance=77_625),
        CLEAN_EXPECTED[1].model_copy(update={"row_no": 2}),
        CLEAN_EXPECTED[0].model_copy(update={"row_no": 3}),
    ]
    assert result.order == "newest_first"
    assert result.reconciled is True
    assert result.totals_match is True
    assert result.checked_links == 3  # two links between rows, plus the opening line -> oldest row


def test_in_a_newest_first_print_a_wrong_balance_is_reported_on_the_row_above_it():
    # One wrong balance breaks the link into it and the link out of it. The lower row number is
    # the first place the figures stop agreeing, which here is the neighbour above.
    tables = json.loads(json.dumps(NEWEST_FIRST_TABLES))
    tables[0][3][6] = "223.00 Dr"  # printed row 2; was 223.75 Dr
    result = parse_bank_tables(tables)
    assert result.order == "newest_first"
    assert result.reconciled is False
    assert result.first_mismatch_row_no == 1
    assert result.broken_row_nos == [1, 2]


def test_a_plain_balance_with_no_suffix_is_positive_and_dr_is_negative():
    tables = [[HEADER,
               ["01-Jan-2026", "", "Balance brought forward", "", "", "", "100.00"],
               ["02-Jan-2026", "", "ONE", "R1", "300.00", "", "200.00 Dr"],
               ["03-Jan-2026", "", "TWO", "R2", "", "500.00", "300.00"]]]  # fmt: skip
    rows = parse_bank_tables(tables).rows
    assert [row.balance_cents for row in rows] == [-20_000, 30_000]


def test_missing_references_stay_none_and_text_is_trimmed():
    tables = [[HEADER,
               ["02-Jan-2026", "", "  PADDED   TEXT ", "", "10.00", "", "90.00"],
               ["03-Jan-2026", "", "NEXT", " R9 ", "", "5.00", "95.00"]]]  # fmt: skip
    rows = parse_bank_tables(tables).rows
    assert rows[0].receipt_no is None
    assert rows[0].details == "PADDED TEXT"
    assert rows[1].receipt_no == "R9"


# ---------------------------------------------------------------- all ten generated statements


@pytest.mark.parametrize("number", range(BANK_COUNT))
def test_every_generated_bank_statement_parses_to_its_ground_truth(number: int):
    data, truth = build(number)
    result = parse_bank_pdf(data, truth["password"])
    rows = list(result.rows)

    assert len(rows) == len(truth["rows"])
    for row, expected in zip(rows, truth["rows"], strict=True):
        assert row.row_no == expected["row_no"]
        assert row.receipt_no == expected["reference"]
        assert row.occurred_on.isoformat() == expected["date"]
        assert row.details == expected["description"]
        assert row.paid_in_cents == expected["credit_cents"]
        assert row.withdrawn_cents == expected["debit_cents"]
        assert row.balance_cents == expected["printed_balance_cents"]
        assert row.completed_at is None and row.status is None

    assert result.reconciled is truth["reconciles"]
    if truth["reconciles"]:
        assert result.first_mismatch_row_no is None
    else:
        assert result.first_mismatch_row_no == truth["balance_break_row_nos"][0]
    assert result.broken_row_nos == truth["balance_break_row_nos"]
    # Totals use the true opening and closing lines, which tampering does not touch.
    credits = sum(row["credit_cents"] for row in truth["rows"])
    debits = sum(row["debit_cents"] for row in truth["rows"])
    assert result.totals_match is (
        truth["opening_balance_cents"] + credits - debits == truth["closing_balance_cents"]
    )


def test_overdrawn_statements_give_negative_balances():
    for number in (2, 5):  # the generator overdraws these two
        data, truth = build(number)
        balances = [row.balance_cents for row in parse_bank_pdf(data, truth["password"]).rows]
        assert min(balances) < 0
        assert min(balances) == min(row["printed_balance_cents"] for row in truth["rows"])


# ---------------------------------------------------------------- things that must fail clearly


def test_a_wrong_password_is_a_clear_error():
    data, truth = build(0)
    with pytest.raises(DocsvcError):
        parse_bank_pdf(data, truth["wrong_password"])


def test_an_encrypted_statement_without_a_password_is_a_clear_error():
    data, _ = build(0)
    with pytest.raises(DocsvcError):
        parse_bank_pdf(data, None)


def test_an_unencrypted_statement_parses_with_or_without_a_password():
    data, truth = build(1)  # bank-002 is not password-protected
    assert truth["encrypted"] is False
    assert parse_bank_pdf(data, None).rows == parse_bank_pdf(data, "anything").rows


def test_an_mpesa_statement_is_not_a_bank_layout():
    pdf, truth = build_mpesa(DEFAULT_SEED, 0)
    with pytest.raises(DocsvcError):
        parse_bank_pdf(pdf.data, truth["password"])


def test_bytes_that_are_not_a_pdf_are_a_clear_error():
    with pytest.raises(DocsvcError):
        parse_bank_pdf(b"this is not a pdf", None)


def test_tables_without_the_expected_header_are_a_layout_error():
    with pytest.raises(DocsvcError):
        parse_bank_tables([[["Date", "Details", "Amount"], ["02-Jan-2026", "X", "1.00"]]])
    with pytest.raises(DocsvcError):
        parse_bank_tables([])


@pytest.mark.parametrize(
    "bad_row",
    [
        ["32-Jan-2026", "", "BAD DAY", "R", "1.00", "", "9.00"],
        ["02-Foo-2026", "", "BAD MONTH", "R", "1.00", "", "9.00"],
        ["02-Jan-2026", "", "BAD AMOUNT", "R", "1.0x", "", "9.00"],
        ["02-Jan-2026", "", "BAD BALANCE", "R", "1.00", "", "9.00 Xx"],
        ["02-Jan-2026", "", "NEGATIVE", "R", "-1.00", "", "9.00"],
    ],
)
def test_an_unreadable_cell_names_the_problem_instead_of_guessing(bad_row: list[str]):
    with pytest.raises(DocsvcError):
        parse_bank_tables([[HEADER, bad_row]])
