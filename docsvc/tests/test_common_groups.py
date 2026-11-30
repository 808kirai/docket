"""Rows that share a receipt number and a time (an overdraft transfer) are checked as a group.

The statement prints such rows in an order that is not balance order. Inside a group, any order
that adds up is accepted. That is a deliberate, small weakening of the balance check, so these
tests pin down exactly where it stops: outside a group, between groups, and at a group's edges,
everything stays strict. All the figures are invented.
"""

from __future__ import annotations

import itertools
import time
from datetime import UTC, date, datetime, timedelta

from hypothesis import given, settings
from hypothesis import strategies as st

from parsers.common import MAX_GROUP, StatementRow, reconcile

NOON = datetime(2024, 5, 6, 9, 0, 0, tzinfo=UTC)


def make(
    row_no: int,
    balance: int | None,
    *,
    paid_in: int = 0,
    withdrawn: int = 0,
    receipt: str | None = None,
    at: datetime | None = None,
) -> StatementRow:
    return StatementRow(
        row_no=max(row_no, 1),  # callers number the rows with renumbered()
        receipt_no=receipt,
        occurred_on=date(2024, 5, 6),
        completed_at=at,
        details="x",
        status="Completed",
        paid_in_cents=paid_in,
        withdrawn_cents=withdrawn,
        balance_cents=balance,
        counterparty=None,
    )


def renumbered(rows: list[StatementRow]) -> list[StatementRow]:
    """Number the rows 1..n in the order given, as a printed statement is."""
    return [row.model_copy(update={"row_no": i}) for i, row in enumerate(rows, start=1)]


# The example from a real kind of statement, with invented figures. In time order:
#   an ordinary row, then ONE event that printed three lines (receipt SK1, the same second), then
#   an ordinary row. Printed newest first, the three lines come out as overdraft, charge, transfer.
#     transfer   -1,200.00  balance -1,200.00
#     overdraft  +1,230.00  balance    30.00
#     charge        -30.00  balance     0.00
def overdraft_statement() -> list[StatementRow]:
    before = make(0, 0, at=NOON - timedelta(hours=1))  # times let the dates settle the direction
    transfer = make(0, -120_000, withdrawn=120_000, receipt="SK1AAAAAAA", at=NOON)
    overdraft = make(0, 3_000, paid_in=123_000, receipt="SK1AAAAAAA", at=NOON)
    charge = make(0, 0, withdrawn=3_000, receipt="SK1AAAAAAA", at=NOON)
    after = make(0, 10_000, paid_in=10_000, at=NOON + timedelta(hours=1))
    # newest first, as printed: after, then overdraft, charge, transfer, then before
    return renumbered([after, overdraft, charge, transfer, before])


# ---- the case that was reported ----------------------------------------------------------------


def test_an_overdraft_event_printed_out_of_balance_order_reconciles() -> None:
    result = reconcile(overdraft_statement())

    assert result.reconciled is True
    assert result.order == "newest_first"
    assert result.broken_row_nos == []
    assert result.first_mismatch_row_no is None
    assert result.checked_links == 4


def test_the_same_event_printed_oldest_first_in_a_wrong_order_also_reconciles() -> None:
    rows = overdraft_statement()
    before, transfer, charge, overdraft, after = reversed(rows)  # time order, group shuffled
    printed = renumbered([before, charge, transfer, overdraft, after])

    result = reconcile(printed)

    assert (result.reconciled, result.order) == (True, "oldest_first")


# ---- what stays strict -------------------------------------------------------------------------


def test_a_wrong_balance_on_an_ordinary_row_is_still_flagged() -> None:
    rows = overdraft_statement()
    bad = rows[0].model_copy(update={"balance_cents": 10_001})  # the newest ordinary row

    result = reconcile([bad, *rows[1:]])

    assert result.reconciled is False
    assert result.broken_row_nos == [1]  # the link from the group into this row


def test_a_wrong_balance_inside_the_group_is_flagged() -> None:
    rows = overdraft_statement()
    bad = rows[1].model_copy(update={"balance_cents": 3_001})  # the overdraft line

    result = reconcile([rows[0], bad, *rows[2:]])

    assert result.reconciled is False


def test_a_wrong_balance_on_the_groups_first_row_in_time_is_flagged() -> None:
    rows = overdraft_statement()
    bad = rows[3].model_copy(update={"balance_cents": -120_001})  # the transfer: first in time

    result = reconcile([*rows[:3], bad, rows[4]])

    assert result.reconciled is False


def test_a_wrong_balance_on_the_groups_last_row_in_time_is_flagged() -> None:
    rows = overdraft_statement()
    bad = rows[2].model_copy(update={"balance_cents": 1})  # the charge: last before the next row

    result = reconcile([rows[0], rows[1], bad, *rows[3:]])

    assert result.reconciled is False


def test_a_wrong_amount_inside_the_group_is_flagged() -> None:
    rows = overdraft_statement()
    bad = rows[2].model_copy(update={"withdrawn_cents": 2_999})  # the charge

    assert reconcile([rows[0], rows[1], bad, *rows[3:]]).reconciled is False


def test_a_wrong_amount_on_the_row_after_the_group_is_flagged() -> None:
    rows = overdraft_statement()
    bad = rows[0].model_copy(update={"paid_in_cents": 10_001})

    result = reconcile([bad, *rows[1:]])

    assert result.reconciled is False
    assert result.broken_row_nos == [1]


def test_rows_with_the_same_receipt_but_a_different_time_are_not_a_group() -> None:
    rows = overdraft_statement()
    moved = rows[2].model_copy(update={"completed_at": NOON + timedelta(seconds=1)})

    result = reconcile([rows[0], rows[1], moved, *rows[3:]])

    assert result.reconciled is False  # strict again: the printed order does not add up


def test_rows_with_the_same_time_but_a_different_receipt_are_not_a_group() -> None:
    rows = overdraft_statement()
    other = rows[2].model_copy(update={"receipt_no": "SK2BBBBBBB"})

    assert reconcile([rows[0], rows[1], other, *rows[3:]]).reconciled is False


def test_rows_with_no_receipt_or_no_time_are_never_grouped() -> None:
    # Bank rows (WP4) have no receipt-and-time pairs, so they must read exactly as before: a row
    # that is out of order is a break. Shuffle an honest chain whose rows all share None.
    chain = [make(0, 100, paid_in=100), make(0, 150, paid_in=50), make(0, 120, withdrawn=30)]
    shuffled = renumbered([chain[0], chain[2], chain[1]])

    assert reconcile(shuffled).reconciled is False
    assert reconcile(renumbered(chain)).reconciled is True

    no_time = [row.model_copy(update={"receipt_no": "SKCCCCCCCC"}) for row in chain]
    assert reconcile(renumbered([no_time[0], no_time[2], no_time[1]])).reconciled is False

    no_receipt = [row.model_copy(update={"completed_at": NOON}) for row in chain]
    assert reconcile(renumbered([no_receipt[0], no_receipt[2], no_receipt[1]])).reconciled is False


def test_a_group_that_is_too_big_to_search_stays_strict() -> None:
    size = MAX_GROUP + 1
    balance = 0
    event = []
    for i in range(size):
        balance += 1_000 * (i + 1)
        event.append(make(0, balance, paid_in=1_000 * (i + 1), receipt="SK9ZZZZZZZ", at=NOON))

    assert reconcile(renumbered(event)).reconciled is True  # in order: fine
    shuffled = [event[1], event[0], *event[2:]]
    assert reconcile(renumbered(shuffled)).reconciled is False  # out of order and too big: flagged


def test_a_group_at_the_cap_is_still_searched() -> None:
    balance = 0
    event = []
    for i in range(MAX_GROUP):
        balance += 1_000 * (i + 1)
        event.append(make(0, balance, paid_in=1_000 * (i + 1), receipt="SK9ZZZZZZZ", at=NOON))
    shuffled = [event[3], event[1], event[5], event[0], event[4], event[2]]

    assert reconcile(renumbered(shuffled)).reconciled is True


# ---- a crafted file cannot make it slow --------------------------------------------------------


def test_two_hundred_rows_sharing_a_receipt_and_time_take_no_time() -> None:
    # One big group: above the cap, so it is not searched at all.
    rows = renumbered(
        [make(0, 100 + i, paid_in=1, receipt="SK7QQQQQQQ", at=NOON) for i in range(200)]
    )

    started = time.monotonic()
    result = reconcile(rows)

    assert time.monotonic() - started < 1.0
    assert result.checked_links == 199


def test_many_small_groups_that_are_hard_to_search_still_take_little_time() -> None:
    # 500 groups of 6 whose rows all look alike, so many orders nearly add up: the worst case.
    rows = []
    for g in range(500):
        for _ in range(MAX_GROUP):
            rows.append(make(0, 500, paid_in=0, withdrawn=0, receipt=f"SK{g:08d}", at=NOON))
    rows[-1] = rows[-1].model_copy(update={"balance_cents": 501})  # force a break at the end

    started = time.monotonic()
    result = reconcile(renumbered(rows))

    assert time.monotonic() - started < 5.0
    assert result.reconciled is False


# ---- properties --------------------------------------------------------------------------------


@st.composite
def statements(draw: st.DrawFn) -> dict:
    """An honest statement in time order with one event of 2..MAX_GROUP lines inside it.

    Steps are distinct multiples of 1,000 so no wrong reading of the order can add up by chance."""
    size = draw(st.integers(min_value=2, max_value=MAX_GROUP))
    before = draw(st.integers(min_value=1, max_value=4))
    after = draw(st.integers(min_value=1, max_value=4))
    count = before + size + after
    thousands = draw(
        st.lists(
            st.integers(min_value=1, max_value=10**5), min_size=count, max_size=count, unique=True
        )
    )
    signs = draw(st.lists(st.sampled_from([1, -1]), min_size=count, max_size=count))
    start = draw(st.integers(min_value=-(10**8), max_value=10**8))
    rows = []
    balance = start
    for i, (k, sign) in enumerate(zip(thousands, signs, strict=True)):
        step = 1000 * k * sign
        balance += step
        in_event = before <= i < before + size
        rows.append(
            make(
                0,
                balance,
                paid_in=max(step, 0),
                withdrawn=max(-step, 0),
                receipt="SK5EVENT00" if in_event else f"SK6SOLO{i:03d}",
                at=NOON if in_event else NOON + timedelta(minutes=i + 1),
            )
        )
    return {
        "rows": rows,
        "group": range(before, before + size),
        "newest_first": draw(st.booleans()),
        "seed": draw(st.randoms(use_true_random=False)),
    }


def printed_from(case: dict, rows: list[StatementRow]) -> list[StatementRow]:
    """The rows as printed: the event's lines shuffled among themselves, then the direction."""
    group = list(case["group"])
    inside = [rows[i] for i in group]
    case["seed"].shuffle(inside)
    shuffled = [*rows[: group[0]], *inside, *rows[group[-1] + 1 :]]
    return renumbered(shuffled[::-1] if case["newest_first"] else shuffled)


@given(statements())
@settings(max_examples=150)
def test_an_honest_statement_with_its_event_shuffled_reconciles(case: dict) -> None:
    result = reconcile(printed_from(case, case["rows"]))

    assert result.reconciled is True
    assert result.order == ("newest_first" if case["newest_first"] else "oldest_first")
    assert result.broken_row_nos == []


@given(statements(), st.data())
@settings(max_examples=150)
def test_a_wrong_figure_outside_the_group_is_still_flagged(case: dict, data: st.DataObject) -> None:
    rows = case["rows"]
    outside = [i for i in range(len(rows)) if i not in case["group"]]
    at = data.draw(st.sampled_from(outside))
    bump = data.draw(st.integers(min_value=1, max_value=999))
    # The first row in time has nothing before it, so only its balance is ever compared.
    fields = ["balance_cents"] if at == 0 else ["balance_cents", "paid_in_cents", "withdrawn_cents"]
    field = data.draw(st.sampled_from(fields))
    tampered = list(rows)
    tampered[at] = rows[at].model_copy(update={field: getattr(rows[at], field) + bump})

    result = reconcile(printed_from(case, tampered))

    assert result.reconciled is False
    assert result.broken_row_nos  # and it names where the figures stop agreeing


def chains_in_some_order(printed: list[StatementRow]) -> bool:
    """The oracle, by brute force: does some direction and some order of each group add up?"""
    for sequence in (printed, printed[::-1]):
        runs = []
        for row in sequence:
            key = (row.receipt_no, row.completed_at)
            if runs and runs[-1][0] == key and row.receipt_no is not None:
                runs[-1][1].append(row)
            else:
                runs.append((key, [row]))
        for orders in itertools.product(*(itertools.permutations(rows) for _, rows in runs)):
            flat = [row for order in orders for row in order]
            if all(
                later.balance_cents
                == earlier.balance_cents + later.paid_in_cents - later.withdrawn_cents
                for earlier, later in zip(flat, flat[1:], strict=False)
            ):
                return True
    return False


@given(statements(), st.data())
@settings(max_examples=150)
def test_a_wrong_figure_inside_the_group_is_flagged_unless_some_order_adds_up(
    case: dict, data: st.DataObject
) -> None:
    rows = case["rows"]
    at = data.draw(st.sampled_from(list(case["group"])))
    bump = data.draw(st.integers(min_value=1, max_value=999))
    field = data.draw(st.sampled_from(["balance_cents", "paid_in_cents", "withdrawn_cents"]))
    tampered = list(rows)
    tampered[at] = rows[at].model_copy(update={field: getattr(rows[at], field) + bump})
    printed = printed_from(case, tampered)

    result = reconcile(printed)

    assert result.reconciled is chains_in_some_order(printed)


@given(statements(), st.data())
@settings(max_examples=100)
def test_a_wrong_balance_on_a_group_edge_row_is_flagged(case: dict, data: st.DataObject) -> None:
    rows = case["rows"]
    group = list(case["group"])
    edge = data.draw(st.sampled_from([group[0], group[-1]]))  # first or last row in time
    bump = data.draw(st.integers(min_value=1, max_value=999))
    tampered = list(rows)
    tampered[edge] = rows[edge].model_copy(
        update={"balance_cents": rows[edge].balance_cents + bump}
    )
    printed = printed_from(case, tampered)

    assert reconcile(printed).reconciled is chains_in_some_order(printed)
