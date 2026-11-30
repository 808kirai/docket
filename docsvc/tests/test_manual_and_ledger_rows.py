"""Manual entry and ledger rows (WP4).

Done when: manual entry produces the same ledger rows as the parsed statement. Direction is always
chosen by the user for each row and never inferred; a row with both or neither amount is an error.
The golden tests use the hand-typed data in golden_bank.py.
"""

import string
from datetime import date
from typing import Any

import pytest
from golden_bank import (
    GOLDEN_DIRECTIONS,
    GOLDEN_LEDGER,
    GOLDEN_MANUAL_ENTRIES,
    GOLDEN_ROWS,
    bank_row,
)
from hypothesis import given, settings
from hypothesis import strategies as st

from parsers.bank import parse_bank_tables
from parsers.errors import DocsvcError
from parsers.ledger import LedgerRow, to_ledger_rows
from parsers.manual import ManualEntry, rows_from_manual

DIRECTIONS = (
    "client_to_advocate",
    "third_party_to_advocate",
    "advocate_to_client",
    "advocate_to_third_party",
)
HEADER = ["Date", "Value date", "Description", "Reference", "Debit", "Credit", "Balance"]
MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")


def as_tuples(ledger: list[LedgerRow]) -> list[tuple[date, int, str, int]]:
    return [(row.occurred_on, row.amount_cents, row.direction, row.row_no) for row in ledger]


def entries(*rows: dict[str, str]) -> list[ManualEntry]:
    return [ManualEntry(**row) for row in rows]


def entry(day: str = "02-Jan-2026", **values: str) -> dict[str, str]:
    base = {"date": day, "description": "SAMPLE", "reference": "", "debit": "", "credit": "",
            "balance": ""}  # fmt: skip
    return {**base, **values}


# ---------------------------------------------------------------- golden: ledger rows


def test_golden_directions_give_the_hand_typed_ledger_rows():
    ledger = to_ledger_rows(GOLDEN_ROWS, GOLDEN_DIRECTIONS)
    assert as_tuples(ledger) == GOLDEN_LEDGER


def test_ledger_rows_come_out_in_row_order_whatever_order_directions_were_given():
    shuffled = dict(reversed(list(GOLDEN_DIRECTIONS.items())))
    assert as_tuples(to_ledger_rows(GOLDEN_ROWS, shuffled)) == GOLDEN_LEDGER


def test_only_rows_the_user_picked_become_ledger_rows():
    assert to_ledger_rows(GOLDEN_ROWS, {}) == []
    assert [row.row_no for row in to_ledger_rows(GOLDEN_ROWS, {5: "advocate_to_client"})] == [5]


def test_the_amount_is_paid_in_or_withdrawn_whichever_is_set():
    credit = bank_row(1, "R1", date(2026, 1, 2), "IN", paid_in=500, balance=500)
    debit = bank_row(2, "R2", date(2026, 1, 3), "OUT", withdrawn=200, balance=300)
    ledger = to_ledger_rows([credit, debit], {1: "client_to_advocate", 2: "advocate_to_client"})
    assert [row.amount_cents for row in ledger] == [500, 200]


def test_the_direction_is_not_inferred_from_credit_or_debit():
    credit = bank_row(1, "R1", date(2026, 1, 2), "IN", paid_in=500, balance=500)
    for direction in DIRECTIONS:  # any direction is accepted for a credit
        assert to_ledger_rows([credit], {1: direction})[0].direction == direction


@pytest.mark.parametrize("paid_in, withdrawn", [(100, 100), (0, 0)])
def test_a_row_with_both_or_neither_amount_is_an_error(paid_in: int, withdrawn: int):
    row = bank_row(
        1, "R1", date(2026, 1, 2), "ODD", paid_in=paid_in, withdrawn=withdrawn, balance=0
    )
    with pytest.raises(DocsvcError):
        to_ledger_rows([row], {1: "client_to_advocate"})


def test_such_a_row_is_fine_while_the_user_does_not_pick_it():
    odd = bank_row(1, "R1", date(2026, 1, 2), "ODD", balance=0)
    good = bank_row(2, "R2", date(2026, 1, 2), "GOOD", paid_in=5, balance=5)
    assert [row.row_no for row in to_ledger_rows([odd, good], {2: "client_to_advocate"})] == [2]


def test_an_unknown_row_number_or_direction_is_an_error():
    with pytest.raises(DocsvcError):
        to_ledger_rows(GOLDEN_ROWS, {99: "client_to_advocate"})
    with pytest.raises(DocsvcError):
        to_ledger_rows(GOLDEN_ROWS, {1: "somewhere_else"})
    with pytest.raises(DocsvcError):
        to_ledger_rows(GOLDEN_ROWS, {1: ""})


# ---------------------------------------------------------------- golden: manual entry


def test_the_golden_manual_set_gives_the_same_rows_and_ledger_rows_as_the_statement():
    result = rows_from_manual(entries(*GOLDEN_MANUAL_ENTRIES))
    assert list(result.rows) == GOLDEN_ROWS
    assert as_tuples(to_ledger_rows(result.rows, GOLDEN_DIRECTIONS)) == GOLDEN_LEDGER
    assert result.reconciled is True
    assert result.first_mismatch_row_no is None
    assert result.checked_links == len(GOLDEN_ROWS) - 1


def test_manual_rows_are_numbered_in_the_order_they_were_typed():
    result = rows_from_manual(
        entries(entry(debit="1.00"), entry(credit="2.00"), entry(debit="3.00"))
    )
    assert [row.row_no for row in result.rows] == [1, 2, 3]


def test_manual_rows_follow_the_bank_rules():
    row = rows_from_manual(entries(entry(debit="12.50", reference="R7"))).rows[0]
    assert row.completed_at is None and row.status is None and row.counterparty is None
    assert row.withdrawn_cents == 1250 and row.paid_in_cents == 0
    assert row.receipt_no == "R7"


@pytest.mark.parametrize("typed", ["1250000.00", "1,250,000.00", "1250000", "1,250,000"])
def test_amounts_can_be_typed_with_or_without_commas_and_cents(typed: str):
    assert rows_from_manual(entries(entry(credit=typed))).rows[0].paid_in_cents == 125_000_000


@pytest.mark.parametrize("typed", ["03-Jun-2025", "2025-06-03"])
def test_dates_can_be_typed_as_on_the_statement_or_as_iso(typed: str):
    assert rows_from_manual(entries(entry(day=typed, debit="1.00"))).rows[0].occurred_on == date(
        2025, 6, 3
    )


@pytest.mark.parametrize(
    "typed, cents",
    [("223.75 Dr", -22_375), ("223.75 Cr", 22_375), ("-223.75", -22_375), ("223.75", 22_375)],
)
def test_balances_can_be_typed_with_a_suffix_or_a_sign(typed: str, cents: int):
    assert (
        rows_from_manual(entries(entry(debit="1.00", balance=typed))).rows[0].balance_cents == cents
    )


def test_reconcile_runs_only_when_every_balance_was_given():
    none_given = rows_from_manual(entries(entry(debit="1.00"), entry(debit="2.00")))
    assert (
        none_given.reconciled is None
        and none_given.checked_links == 0
        and none_given.first_mismatch_row_no is None
    )
    some_missing = rows_from_manual(
        entries(entry(credit="9.00", balance="9.00"), entry(debit="2.00"))
    )
    assert some_missing.reconciled is None
    only_one = rows_from_manual(entries(entry(credit="9.00", balance="9.00")))
    assert only_one.reconciled is None, "one row has nothing to be checked against"
    assert only_one.rows[0].balance_cents == 900


def test_a_wrong_balance_typed_by_hand_is_reported():
    result = rows_from_manual(
        entries(
            entry(credit="10.00", balance="10.00"),
            entry(debit="3.00", balance="7.00"),
            entry(debit="2.00", balance="6.00"),  # should be 5.00
        )
    )
    assert result.reconciled is False
    assert result.first_mismatch_row_no == 3


@pytest.mark.parametrize(
    "bad",
    [
        entry(day="31-Feb-2026", debit="1.00"),
        entry(day="not a date", debit="1.00"),
        entry(day="", debit="1.00"),
        entry(description="", debit="1.00"),
        entry(description="   ", debit="1.00"),
        entry(debit="-5.00"),
        entry(credit="1.0x"),
        entry(debit="1.00", balance="5.00 Xx"),
    ],
)
def test_bad_manual_input_is_a_clear_error_not_a_guess(bad: dict[str, str]):
    with pytest.raises(DocsvcError):
        rows_from_manual(entries(bad))


def test_an_empty_manual_list_is_an_error():
    with pytest.raises(DocsvcError):
        rows_from_manual([])


# ---------------------------------------------------------------- property: same ledger rows

text = (
    st.text(alphabet=string.ascii_uppercase + string.digits + " ", min_size=1, max_size=40)
    .map(lambda value: " ".join(value.split()))
    .filter(bool)
)
reference = st.one_of(
    st.none(), st.text(alphabet=string.ascii_uppercase + string.digits, min_size=1, max_size=12)
)
transaction = st.tuples(
    st.dates(min_value=date(2020, 1, 1), max_value=date(2035, 12, 31)),
    text,
    reference,
    st.booleans(),  # True = credit, False = debit
    st.integers(min_value=1, max_value=10**9),  # cents
    st.sampled_from(DIRECTIONS),
)


def money(cents: int, commas: bool) -> str:
    whole, fraction = divmod(abs(cents), 100)
    return f"{whole:,}.{fraction:02d}" if commas else f"{whole}.{fraction:02d}"


def balance_text(cents: int, style: str) -> str:
    if style == "plain":
        return money(cents, True)
    if style == "cr":
        return money(cents, True) + " Cr"
    return money(cents, True) + (" Dr" if cents < 0 else " Cr")


@given(
    st.lists(transaction, min_size=1, max_size=25),
    st.integers(min_value=0, max_value=10**9),
    st.sampled_from(["plain", "cr", "cr_dr"]),
    st.booleans(),
    st.booleans(),
)
@settings(max_examples=150, deadline=None)
def test_statement_cells_and_manual_entry_give_identical_ledger_rows(
    transactions: list[tuple[Any, ...]], opening: int, style: str, commas: bool, iso_dates: bool
):
    # A statement lists transactions in date order (reconcile() uses the dates to settle ties).
    transactions = sorted(transactions, key=lambda item: item[0])
    # Work out the running balances with plain integers.
    balances = []
    running = opening
    for _, _, _, is_credit, cents, _ in transactions:
        running += cents if is_credit else -cents
        balances.append(running)
    if min(balances) < 0:
        style = "cr_dr"  # only this style can print a negative balance

    cells = [
        HEADER,
        ["01-Jan-2020", "", "Balance brought forward", "", "", "", balance_text(opening, style)],
    ]
    typed = []
    expected = []
    for number, ((day, description, ref, is_credit, cents, direction), balance) in enumerate(
        zip(transactions, balances, strict=True), start=1
    ):
        statement_day = f"{day.day:02d}-{MONTHS[day.month - 1]}-{day.year}"
        amount = money(cents, True)
        cells.append([statement_day, "", description, ref or "", "" if is_credit else amount,
                      amount if is_credit else "", balance_text(balance, style)])  # fmt: skip
        typed.append(entry(
            day=day.isoformat() if iso_dates else statement_day,
            description=description,
            reference=ref or "",
            debit="" if is_credit else money(cents, commas),
            credit=money(cents, commas) if is_credit else "",
            balance=balance_text(balance, "cr_dr"),
        ))  # fmt: skip
        expected.append((day, cents, direction, number))
    cells.append(
        [
            "01-Jan-2036",
            "",
            "Balance carried forward",
            "",
            "",
            "",
            balance_text(balances[-1], style),
        ]
    )
    directions = {number: direction for (_, _, _, _, _, direction), number in
                  zip(transactions, range(1, len(transactions) + 1), strict=True)}  # fmt: skip

    parsed = parse_bank_tables([cells])
    manual = rows_from_manual(entries(*typed))

    assert list(parsed.rows) == list(manual.rows)
    assert as_tuples(to_ledger_rows(parsed.rows, directions)) == expected
    assert as_tuples(to_ledger_rows(manual.rows, directions)) == expected
    assert parsed.reconciled is True and parsed.totals_match is True
    assert manual.reconciled is (True if len(transactions) > 1 else None)


@given(st.lists(transaction, min_size=1, max_size=25))
@settings(max_examples=100, deadline=None)
def test_ledger_amounts_add_up_to_the_picked_rows_and_are_never_negative(
    transactions: list[tuple[Any, ...]],
):
    rows = [
        bank_row(
            number, ref, day, description,
            paid_in=cents if is_credit else 0, withdrawn=0 if is_credit else cents, balance=0,
        )
        for number, (day, description, ref, is_credit, cents, _) in enumerate(transactions, start=1)
    ]  # fmt: skip
    directions = {number: tx[5] for number, tx in enumerate(transactions, start=1)}
    ledger = to_ledger_rows(rows, directions)
    assert sum(row.amount_cents for row in ledger) == sum(tx[4] for tx in transactions)
    assert all(row.amount_cents > 0 for row in ledger)
    assert [row.row_no for row in ledger] == sorted(directions)
