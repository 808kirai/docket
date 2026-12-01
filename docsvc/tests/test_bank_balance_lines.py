"""The opening and closing lines of a bank statement move no money, and only those are read as such.

A line is the opening (or closing) line when its description says so AND its Debit and Credit are
empty or zero. A transaction whose description merely starts with "Opening balance ..." and that
moves money is an ordinary row: dropping it from the rows would lose a transaction.
"""

import json
from typing import Any

import pytest

from generators import DEFAULT_SEED
from generators.bank import build_bank
from generators.generate import BANK_COUNT
from parsers.bank import parse_bank_pdf, parse_bank_tables
from parsers.errors import LayoutNotRecognised

HEADER = ["Date", "Value date", "Description", "Reference", "Debit", "Credit", "Balance"]
OPENING = ["01-Jan-2026", "", "Balance brought forward", "", "", "", "100.00 Cr"]
CLOSING = ["31-Jan-2026", "", "Balance carried forward", "", "", "", "85.00 Cr"]
FIRST = ["02-Jan-2026", "", "RENT", "R1", "20.00", "", "80.00 Cr"]
SECOND = ["03-Jan-2026", "", "REFUND", "R2", "", "5.00", "85.00 Cr"]


def parse(*lines: list[str]):
    return parse_bank_tables([[HEADER, *lines]])


def test_an_opening_looking_transaction_with_a_debit_is_a_row_when_there_is_no_opening_line():
    fee = ["02-Jan-2026", "", "OPENING BALANCE ADJUSTMENT FEE", "R1", "10.00", "", "90.00 Cr"]
    result = parse(fee, SECOND[:6] + ["95.00 Cr"])
    assert [row.details for row in result.rows] == [
        "OPENING BALANCE ADJUSTMENT FEE",
        "REFUND",
    ]
    assert result.rows[0].withdrawn_cents == 1_000
    assert result.totals_match is None, "there is no opening line, so there is nothing to compare"
    assert result.reconciled is True


def test_a_closing_looking_transaction_with_a_credit_is_a_row_when_there_is_no_closing_line():
    interest = ["03-Jan-2026", "", "CLOSING BALANCE INTEREST", "R2", "", "2.50", "87.50 Cr"]
    result = parse(["02-Jan-2026", "", "RENT", "R1", "10.00", "", "85.00 Cr"], interest)
    assert [row.details for row in result.rows] == ["RENT", "CLOSING BALANCE INTEREST"]
    assert result.rows[1].paid_in_cents == 250
    assert result.totals_match is None
    assert result.reconciled is True


def test_the_genuine_lines_are_still_read_next_to_transactions_that_look_like_them():
    look_alike_in = [
        "02-Jan-2026",
        "",
        "OPENING BALANCE TRANSFER IN",
        "R1",
        "",
        "10.00",
        "110.00 Cr",
    ]
    look_alike_out = ["03-Jan-2026", "", "CLOSING BALANCE FEE", "R2", "5.00", "", "105.00 Cr"]
    closing = ["31-Jan-2026", "", "Balance carried forward", "", "", "", "105.00 Cr"]
    result = parse(OPENING, look_alike_in, look_alike_out, closing)
    assert [row.details for row in result.rows] == [
        "OPENING BALANCE TRANSFER IN",
        "CLOSING BALANCE FEE",
    ]
    assert result.totals_match is True
    assert result.reconciled is True
    assert result.checked_links == 2, "the opening line to row 1, and row 1 to row 2"


@pytest.mark.parametrize("zero", ["0.00", "0", " 0.00 "])
def test_a_genuine_line_may_print_a_zero_in_debit_and_credit(zero: str):
    opening = ["01-Jan-2026", "", "Balance brought forward", "", zero, zero, "100.00 Cr"]
    closing = ["31-Jan-2026", "", "Balance carried forward", "", zero, zero, "85.00 Cr"]
    result = parse(opening, FIRST, SECOND, closing)
    assert [row.row_no for row in result.rows] == [1, 2]
    assert result.totals_match is True


@pytest.mark.parametrize("label", ["Opening balance", "Balance brought forward"])
def test_an_unreadable_amount_on_such_a_line_is_an_error_naming_the_row(label: str):
    line = ["02-Jan-2026", "", label, "", "1.0x", "", "99.00 Cr"]
    with pytest.raises(LayoutNotRecognised) as info:
        parse(line)
    assert info.value.row_no == 1


def build(number: int) -> tuple[bytes, dict[str, Any]]:
    pdf, truth = build_bank(DEFAULT_SEED, number)
    return pdf.data, json.loads(json.dumps(truth))


@pytest.mark.parametrize("number", range(BANK_COUNT))
def test_the_genuine_lines_of_every_generated_statement_are_still_recognised(number: int):
    data, truth = build(number)
    result = parse_bank_pdf(data, truth["password"])
    # Every transaction is a row, so neither line was taken for a transaction or the reverse ...
    assert len(result.rows) == len(truth["rows"])
    # ... and both lines were found: the totals could be compared, and the opening line was linked
    # to row 1 as well as every row to the next.
    assert result.totals_match is not None
    assert result.checked_links == len(truth["rows"])
