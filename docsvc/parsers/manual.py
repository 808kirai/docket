"""Manual entry (WP4): the fallback when a statement cannot be read.

A person types each transaction line as it is printed on the statement: date, description,
reference, debit, credit and, if they want it checked, the balance. The text goes through the same
reader as the bank parser (parsers/bank_cells.py), so the same line gives the same StatementRow
whether it came from a PDF or from the keyboard. Rows are numbered 1, 2, 3 in the order typed.

Balances are optional. The balance check runs only when there are at least two rows and every row
has a balance. Otherwise `reconciled` is None, which means "not checked", not "correct". No AI.
"""

from __future__ import annotations

from collections.abc import Sequence

from pydantic import BaseModel, ConfigDict, Field

from parsers.bank_cells import CellError, clean, read_row
from parsers.common import Order, StatementRow, reconcile
from parsers.errors import InvalidEntry

# Service limit (not an app setting, not a legal rule): a hand-typed list, not a whole archive.
MAX_MANUAL_ENTRIES = 500


class ManualEntry(BaseModel):
    """One line as typed. Every field is text, so a person can type 1,250,000.00 or 1250000."""

    model_config = ConfigDict(extra="forbid")

    date: str = Field(max_length=32)  # 03-Jun-2025 or 2025-06-03
    description: str = Field(max_length=300)
    reference: str | None = Field(default=None, max_length=64)
    debit: str | None = Field(default=None, max_length=32)  # money that left the account
    credit: str | None = Field(default=None, max_length=32)  # money that came in
    balance: str | None = Field(default=None, max_length=32)  # 223.75, 223.75 Cr or 223.75 Dr


class ManualResult(BaseModel):
    rows: list[StatementRow]
    order: Order | None
    # None when the balances were not all given (or there are fewer than two rows): not checked.
    reconciled: bool | None
    first_mismatch_row_no: int | None
    checked_links: int


def rows_from_manual(entries: Sequence[ManualEntry]) -> ManualResult:
    """Turn typed lines into rows. An unusable line raises InvalidEntry with its row number."""
    if not entries or len(entries) > MAX_MANUAL_ENTRIES:
        raise InvalidEntry
    rows: list[StatementRow] = []
    for row_no, entry in enumerate(entries, start=1):
        if not clean(entry.description):
            raise InvalidEntry(row_no=row_no)
        try:
            rows.append(
                read_row(
                    row_no,
                    day=entry.date,
                    description=entry.description,
                    reference=entry.reference or "",
                    debit=entry.debit or "",
                    credit=entry.credit or "",
                    balance=entry.balance or "",
                )
            )
        except CellError:
            raise InvalidEntry(row_no=row_no) from None

    if len(rows) < 2 or any(row.balance_cents is None for row in rows):
        return ManualResult(
            rows=rows, order=None, reconciled=None, first_mismatch_row_no=None, checked_links=0
        )
    check = reconcile(rows)
    return ManualResult(
        rows=rows,
        order=check.order,
        reconciled=check.reconciled,
        first_mismatch_row_no=check.first_mismatch_row_no,
        checked_links=check.checked_links,
    )
