"""Nothing that arrives as a bank statement ends as an unexplained internal error.

An `internal_error` tells the person "try again", which is wrong for a file that will never open.
Whatever happens to the bytes or to the table, the parser either returns rows or raises a
DocsvcError whose code the person can act on. WP3's test_mpesa_damaged.py does the same for the
M-Pesa parser.
"""

import json
from typing import Any

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st
from pdfmaker import undecodable_pdf

from generators import DEFAULT_SEED
from generators.bank import build_bank
from parsers.bank import HEADER, parse_bank_pdf, parse_bank_tables
from parsers.errors import DocsvcError, LayoutNotRecognised, NotAPdf

# bank-001 has no password, so every flipped byte is in the statement itself.
_pdf, _truth = build_bank(DEFAULT_SEED, 1)
GOOD: bytes = _pdf.data
assert json.loads(json.dumps(_truth))["password"] is None


def test_a_pdf_that_opens_but_whose_page_cannot_be_decoded_is_not_a_pdf_we_can_read() -> None:
    with pytest.raises(NotAPdf):
        parse_bank_pdf(undecodable_pdf(), None)


@given(
    flips=st.lists(
        st.tuples(st.integers(0, len(GOOD) - 1), st.integers(0, 255)), min_size=1, max_size=40
    ),
    cut=st.one_of(st.none(), st.integers(0, len(GOOD))),
)
@settings(max_examples=150, deadline=None)
def test_damaged_bytes_give_rows_or_a_named_error(
    flips: list[tuple[int, int]], cut: int | None
) -> None:
    damaged = bytearray(GOOD)
    for at, value in flips:
        damaged[at] = value
    if cut is not None:
        damaged = damaged[:cut]

    try:
        parse_bank_pdf(bytes(damaged), None)
    except DocsvcError:
        pass  # a code the person can act on


# Cells as pdfplumber hands them over: text, None for an empty cell, any length of text, and rows
# of any width. Mostly the header's own words, so many examples get past the first check.
_cell = st.one_of(
    st.none(),
    st.sampled_from(
        ["", " ", "Date", "Balance", "02-Jan-2026", "1.00", "9.00 Dr", "Balance brought forward"]
    ),
    st.text(max_size=12),
)
_row = st.lists(_cell, max_size=9)
_table = st.lists(st.one_of(_row, st.just(list(HEADER))), max_size=6)


@given(tables=st.lists(_table, max_size=4))
@settings(max_examples=300, deadline=None)
def test_any_table_gives_rows_or_a_named_error(tables: list[list[list[str | None]]]) -> None:
    try:
        parse_bank_tables(tables)
    except DocsvcError:
        pass


@pytest.mark.parametrize(
    "short_row",
    [
        ["02-Jan-2026"],
        ["02-Jan-2026", "", "ONLY THREE CELLS"],
        ["02-Jan-2026", "", "SIX CELLS", "R", "1.00", ""],
        ["02-Jan-2026", "", "EIGHT CELLS", "R", "1.00", "", "9.00", "extra"],
    ],
)
def test_a_row_with_the_wrong_number_of_cells_names_its_row(short_row: list[Any]) -> None:
    good = ["01-Jan-2026", "", "FIRST", "R1", "1.00", "", "9.00"]
    with pytest.raises(LayoutNotRecognised) as info:
        parse_bank_tables([[list(HEADER), good, short_row]])
    assert info.value.row_no == 2


@pytest.mark.parametrize("blank_row", [[], [None], ["", " "], [None] * 7])
def test_a_blank_row_of_any_width_is_ignored(blank_row: list[Any]) -> None:
    good = ["01-Jan-2026", "", "FIRST", "R1", "1.00", "", "9.00"]
    result = parse_bank_tables([[list(HEADER), good, blank_row]])
    assert [r.row_no for r in result.rows] == [1]


# ---- a table that is not the statement's own


def test_a_table_before_the_header_is_ignored() -> None:
    account_box = [["Account name", "SYNTHETIC"], ["Account no.", "0000"]]
    row = ["01-Jan-2026", "", "FIRST", "R1", "1.00", "", "9.00"]
    result = parse_bank_tables([account_box, [list(HEADER), row]])
    assert [r.row_no for r in result.rows] == [1]


def test_a_table_with_other_columns_after_the_header_is_not_ignored() -> None:
    # It could hold transactions on a page whose layout changed. Dropping it without a word would
    # lose them, so the statement is not read and the person is offered manual entry.
    row = ["01-Jan-2026", "", "FIRST", "R1", "1.00", "", "9.00"]
    stray = [["Date", "Details", "Amount"], ["02-Jan-2026", "SECOND", "5.00"]]
    with pytest.raises(LayoutNotRecognised) as info:
        parse_bank_tables([[list(HEADER), row], stray])
    assert info.value.row_no == 2


def test_an_empty_table_after_the_header_is_ignored() -> None:
    row = ["01-Jan-2026", "", "FIRST", "R1", "1.00", "", "9.00"]
    empty = [[None, None], ["", " "]]
    result = parse_bank_tables([[list(HEADER), row], empty, []])
    assert [r.row_no for r in result.rows] == [1]


def test_a_later_page_with_the_same_columns_and_no_header_is_read() -> None:
    first = ["01-Jan-2026", "", "FIRST", "R1", "1.00", "", "9.00"]
    second = ["02-Jan-2026", "", "SECOND", "R2", "1.00", "", "8.00"]
    result = parse_bank_tables([[list(HEADER), first], [second]])
    assert [r.row_no for r in result.rows] == [1, 2]
    assert result.reconciled is True
