"""From statement rows to ledger rows (WP4).

A ledger row is one movement of money in the shape the ledger needs: date, amount in cents,
direction and the statement row it came from. The user picks which rows belong to the money trail
and says which way each one moved. Code never works the direction out: a credit on one person's
statement is a debit on another's, so only the user knows. A row with both or neither amount is
an error, because it cannot be a single movement. No AI.

Parsed rows and manual rows go through this one function, so the same transactions give the same
ledger rows whichever way they were entered.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from datetime import date
from typing import Literal, get_args

from pydantic import BaseModel, ConfigDict, Field

from parsers.common import Cents, StatementRow
from parsers.errors import InvalidLedgerRow

Direction = Literal[
    "client_to_advocate",
    "third_party_to_advocate",
    "advocate_to_client",
    "advocate_to_third_party",
]
DIRECTIONS: tuple[str, ...] = get_args(Direction)


class LedgerRow(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    occurred_on: date
    amount_cents: Cents = Field(gt=0)
    direction: Direction
    # The statement row this movement came from (StatementRow.row_no).
    row_no: int = Field(strict=True, gt=0)


def to_ledger_rows(rows: Sequence[StatementRow], directions: Mapping[int, str]) -> list[LedgerRow]:
    """One ledger row for each row number in `directions`, in row order.

    Raises InvalidLedgerRow (with the row number) for an unknown row, a direction that is not one
    of the four, or a row with both or neither of paid in and withdrawn.
    """
    by_number: dict[int, StatementRow] = {}
    for row in rows:
        if row.row_no in by_number:
            raise InvalidLedgerRow(row_no=row.row_no)
        by_number[row.row_no] = row

    ledger: list[LedgerRow] = []
    for row_no in sorted(directions):
        direction = directions[row_no]
        row = by_number.get(row_no)
        if row is None or direction not in DIRECTIONS:
            raise InvalidLedgerRow(row_no=row_no if row_no > 0 else None)
        if (row.paid_in_cents > 0) == (row.withdrawn_cents > 0):
            raise InvalidLedgerRow(row_no=row_no)
        ledger.append(
            LedgerRow(
                occurred_on=row.occurred_on,
                amount_cents=row.paid_in_cents or row.withdrawn_cents,
                direction=direction,  # type: ignore[arg-type]  # checked against DIRECTIONS above
                row_no=row_no,
            )
        )
    return ledger
