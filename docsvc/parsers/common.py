"""The row every statement parser returns, and the balance check that goes with it.

Field names match the extracted_transactions columns, so the web app maps them one to one.
All money is integer cents (KES), never floats. Paid in and withdrawn run from 0 to MAX_CENTS.
A balance is signed (-MAX_CENTS to MAX_CENTS) because a bank account can be overdrawn. No AI.
"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import date, datetime, timedelta
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from parsers.money import MAX_CENTS

Cents = Annotated[int, Field(strict=True, ge=0, le=MAX_CENTS)]
# Same limits as the WP2 balance column: signed, and exact as a JavaScript number.
SignedCents = Annotated[int, Field(strict=True, ge=-MAX_CENTS, le=MAX_CENTS)]
Order = Literal["newest_first", "oldest_first"]


class StatementRow(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    # Position in the statement as printed, starting at 1. Skipped rows keep their number, so
    # a row can always be traced back to its place in the PDF.
    row_no: int = Field(strict=True, gt=0)
    receipt_no: str | None
    # The calendar date in Africa/Nairobi. Always set, even when the source has no time.
    occurred_on: date
    # The moment in UTC. None when the source has no time of day.
    completed_at: datetime | None
    details: str
    status: str | None
    paid_in_cents: Cents
    withdrawn_cents: Cents
    balance_cents: SignedCents | None
    counterparty: str | None

    @field_validator("completed_at")
    @classmethod
    def _must_be_utc(cls, value: datetime | None) -> datetime | None:
        if value is not None and (value.tzinfo is None or value.utcoffset() != timedelta(0)):
            raise ValueError("completed_at must be a timezone-aware UTC time")
        return value


class Reconciliation(BaseModel):
    order: Order | None
    reconciled: bool
    # The first inconsistent link as printed (the lowest row number in broken_row_nos). The mistake
    # may be on that row or on its neighbour in time: one wrong balance breaks two links.
    first_mismatch_row_no: int | None
    # Every inconsistent link, as the row number of the later row of the pair, lowest first.
    broken_row_nos: list[int] = Field(default_factory=list)
    # How many neighbouring pairs of rows were checked. 0 means there was nothing to compare,
    # so "reconciled" says nothing.
    checked_links: int


class ParseResult(BaseModel):
    # Rows that moved money (status Completed, or no status in the source), as printed.
    rows: list[StatementRow]
    # Rows whose status is not Completed. No money moved, so they stay out of the balance check.
    skipped_rows: list[StatementRow]
    order: Order | None
    # True means "no break found", not "verified". With checked_links == 0 (a statement of one
    # row) nothing was compared, so show that row as unchecked.
    reconciled: bool
    # The first inconsistent link as printed. The mistake may be on that row or on its neighbour.
    first_mismatch_row_no: int | None
    # Every inconsistent link: the row number of the later row of each pair, lowest first.
    broken_row_nos: list[int] = Field(default_factory=list)
    checked_links: int
    # Do the statement's own totals agree with the rows? None when it prints no totals.
    totals_match: bool | None


def _broken_links(rows: Sequence[StatementRow], order: Order) -> list[int]:
    """Row numbers whose balance does not follow from the row before it in time.

    A row follows when: balance == earlier balance + paid in - withdrawn. A missing balance
    cannot be verified, so it counts as broken.
    """
    if order == "oldest_first":
        pairs = [(rows[i - 1], rows[i]) for i in range(1, len(rows))]
    else:
        pairs = [(rows[i + 1], rows[i]) for i in range(len(rows) - 1)]
    broken = []
    for earlier, later in pairs:
        if (
            earlier.balance_cents is None
            or later.balance_cents is None
            or later.balance_cents
            != earlier.balance_cents + later.paid_in_cents - later.withdrawn_cents
        ):
            broken.append(later.row_no)
    return broken


def _order_from_dates(first: StatementRow, last: StatementRow) -> Order | None:
    if first.occurred_on != last.occurred_on:
        return "oldest_first" if first.occurred_on < last.occurred_on else "newest_first"
    if first.completed_at and last.completed_at and first.completed_at != last.completed_at:
        return "oldest_first" if first.completed_at < last.completed_at else "newest_first"
    return None


def reconcile(rows: Sequence[StatementRow]) -> Reconciliation:
    """Check that each balance follows from the one before it, in whichever direction fits.

    Statements list rows newest first or oldest first. Both directions are tried and the one with
    fewer breaks wins; a tie is settled by the dates. A break is reported as "inconsistent" with
    row numbers, never as a verdict on the document. One wrong balance breaks two links (into it
    and out of it), so the report points at where the figures stop agreeing, not at which of the
    two rows is wrong.
    """
    ordered = sorted(rows, key=lambda row: row.row_no)
    if len(ordered) < 2:
        # Nothing to compare. "reconciled" is only true because nothing broke; the caller must
        # read checked_links == 0 as "not checked".
        return Reconciliation(
            order=None, reconciled=True, first_mismatch_row_no=None, checked_links=0
        )

    oldest_first = _broken_links(ordered, "oldest_first")
    newest_first = _broken_links(ordered, "newest_first")
    order: Order | None
    if len(oldest_first) != len(newest_first):
        order = "oldest_first" if len(oldest_first) < len(newest_first) else "newest_first"
    else:
        order = _order_from_dates(ordered[0], ordered[-1])
    broken = newest_first if order == "newest_first" else oldest_first
    return Reconciliation(
        order=order,
        reconciled=not broken,
        first_mismatch_row_no=min(broken) if broken else None,
        broken_row_nos=sorted(broken),
        checked_links=len(ordered) - 1,
    )
