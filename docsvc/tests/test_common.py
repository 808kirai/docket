"""The row type and the balance check."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta, timezone

import pytest
from hypothesis import given
from hypothesis import strategies as st
from pydantic import ValidationError

from parsers.common import StatementRow, reconcile
from parsers.money import MAX_CENTS


def make_row(
    row_no: int, balance: int | None, paid_in: int = 0, withdrawn: int = 0
) -> StatementRow:
    return StatementRow(
        row_no=row_no,
        receipt_no=None,
        occurred_on=date(2024, 1, 1) + timedelta(days=row_no),
        completed_at=None,
        details="x",
        status=None,
        paid_in_cents=paid_in,
        withdrawn_cents=withdrawn,
        balance_cents=balance,
        counterparty=None,
    )


def fields(**changes: object) -> dict[str, object]:
    base: dict[str, object] = {
        "row_no": 1,
        "receipt_no": "SKA1B2C3D4",
        "occurred_on": date(2024, 3, 4),
        "completed_at": datetime(2024, 3, 4, 6, 0, tzinfo=UTC),
        "details": "x",
        "status": "Completed",
        "paid_in_cents": 100,
        "withdrawn_cents": 0,
        "balance_cents": 100,
        "counterparty": None,
    }
    return {**base, **changes}


# ---- the row type -------------------------------------------------------------------------------


def test_a_balance_can_be_negative_because_an_account_can_be_overdrawn() -> None:
    assert StatementRow(**fields(balance_cents=-250_000)).balance_cents == -250_000
    assert StatementRow(**fields(balance_cents=-MAX_CENTS)).balance_cents == -MAX_CENTS
    assert StatementRow(**fields(balance_cents=None)).balance_cents is None


@pytest.mark.parametrize(
    "changes",
    [
        {"paid_in_cents": -1},
        {"withdrawn_cents": -1},
        {"paid_in_cents": MAX_CENTS + 1},
        {"balance_cents": MAX_CENTS + 1},
        {"balance_cents": -MAX_CENTS - 1},
        {"paid_in_cents": 1.0},  # a float is never money
        {"balance_cents": 12.5},
        {"paid_in_cents": True},
        {"paid_in_cents": "100"},
        {"row_no": 0},
        {"completed_at": datetime(2024, 3, 4, 6, 0)},  # no time zone
        {"completed_at": datetime(2024, 3, 4, 9, 0, tzinfo=timezone(timedelta(hours=3)))},
        {"surprise": 1},
    ],
)
def test_the_row_type_refuses_bad_values(changes: dict[str, object]) -> None:
    with pytest.raises(ValidationError):
        StatementRow(**fields(**changes))


def test_a_row_cannot_be_changed_after_it_is_made() -> None:
    row = StatementRow(**fields())
    with pytest.raises(ValidationError):
        row.paid_in_cents = 5  # type: ignore[misc]


# ---- reconcile: examples ------------------------------------------------------------------------


def test_nothing_to_compare_is_visible_as_zero_links_checked() -> None:
    for rows in ([], [make_row(1, 5_000)]):
        result = reconcile(rows)
        assert result.checked_links == 0
        assert result.reconciled is True  # nothing broke, but nothing was checked either
        assert result.order is None
        assert result.first_mismatch_row_no is None
        assert result.broken_row_nos == []


def test_a_missing_balance_cannot_be_verified_so_it_counts_as_a_break() -> None:
    rows = [make_row(1, 100, paid_in=100), make_row(2, None, paid_in=50)]
    result = reconcile(rows)
    assert result.reconciled is False
    assert result.first_mismatch_row_no == 2


def test_input_order_does_not_matter_only_row_numbers() -> None:
    rows = [
        make_row(1, 100, paid_in=100),
        make_row(2, 150, paid_in=50),
        make_row(3, 120, withdrawn=30),
    ]
    assert reconcile(list(reversed(rows))) == reconcile(rows)
    assert reconcile(rows).order == "oldest_first"


# ---- reconcile: properties ----------------------------------------------------------------------


def chain(start: int, steps: list[int]) -> list[StatementRow]:
    """Rows oldest first. A positive step is paid in, a negative one is withdrawn."""
    rows = []
    balance = start
    for i, step in enumerate(steps, start=1):
        balance += step
        rows.append(
            make_row(i, balance, paid_in=max(step, 0), withdrawn=max(-step, 0))
        )
    return rows


def printed_newest_first(rows: list[StatementRow]) -> list[StatementRow]:
    count = len(rows)
    return [row.model_copy(update={"row_no": count - row.row_no + 1}) for row in reversed(rows)]


steps_strategy = st.lists(
    st.integers(min_value=1, max_value=10**9).flatmap(
        lambda n: st.sampled_from([n, -n])
    ),
    min_size=2,
    max_size=30,
)
start_strategy = st.integers(min_value=-(10**9), max_value=10**9)


@given(start_strategy, steps_strategy)
def test_an_honest_statement_reconciles_either_way_round(start: int, steps: list[int]) -> None:
    oldest_first = chain(start, steps)
    newest_first = printed_newest_first(oldest_first)

    forward = reconcile(oldest_first)
    backward = reconcile(newest_first)

    assert (forward.reconciled, forward.order) == (True, "oldest_first")
    assert (backward.reconciled, backward.order) == (True, "newest_first")
    assert forward.checked_links == backward.checked_links == len(steps) - 1
    assert forward.first_mismatch_row_no is None
    assert backward.first_mismatch_row_no is None
    assert forward.broken_row_nos == backward.broken_row_nos == []


@given(
    start_strategy,
    # Distinct sizes in whole thousands, and a bump under 1,000: no wrong reading of the order
    # can then reconcile by coincidence, so the expected answer below is exact.
    st.lists(st.integers(min_value=1, max_value=10**6), min_size=3, max_size=30, unique=True),
    st.data(),
)
def test_one_wrong_balance_is_always_found_and_named(
    start: int, thousands: list[int], data: st.DataObject
) -> None:
    signs = data.draw(
        st.lists(st.sampled_from([1, -1]), min_size=len(thousands), max_size=len(thousands))
    )
    steps = [k * 1000 * sign for k, sign in zip(thousands, signs, strict=True)]
    rows = chain(start, steps)
    bump = data.draw(st.integers(min_value=1, max_value=999))
    at = data.draw(st.integers(min_value=0, max_value=len(rows) - 1))  # position as printed
    newest_first = data.draw(st.booleans())

    printed = printed_newest_first(rows) if newest_first else rows
    tampered = [
        row.model_copy(update={"balance_cents": row.balance_cents + bump}) if i == at else row
        for i, row in enumerate(printed)
    ]

    result = reconcile(tampered)

    # Two rows stop following from the one before them in time: the tampered row and the row
    # after it in time (the last one has nothing after it). The report names the first as printed.
    if newest_first:
        expected_row_no = at if at > 0 else 1
    else:
        expected_row_no = at + 1 if at > 0 else 2
    # One wrong balance breaks two links, so two rows are named, except at either end.
    last = len(rows) - 1
    if newest_first:
        named = ([at] if at > 0 else []) + ([at + 1] if at < last else [])
    else:
        named = ([at + 1] if at > 0 else []) + ([at + 2] if at < last else [])
    assert result.reconciled is False
    assert result.first_mismatch_row_no == expected_row_no
    assert result.broken_row_nos == named
    assert result.order == ("newest_first" if newest_first else "oldest_first")
