"""Bank statement parser (WP4): one layout, read from the table in the PDF.

Layout: Date | Value date | Description | Reference | Debit | Credit | Balance, with an opening line
("Balance brought forward") and a closing line ("Balance carried forward"). The header row is
printed again on each page. See parsers/bank_cells.py for how each cell is read.

Row numbers count transaction lines only, in the order printed. Opening and closing lines are not
rows. A line is one of them only if its description says so and it moves no money (Debit and
Credit empty or zero); a transaction that merely starts with "Opening balance" is an ordinary row.
The two lines are used for two extra checks that reconcile() cannot make, because it only compares
neighbouring rows:
  - opening balance -> first row (in time). A mismatch is reported in `reconciled` and
    `first_mismatch_row_no`, and counted in `checked_links`.
  - totals_match: opening + credits - debits equals the closing line, and the last row's printed
    balance equals the closing line. None when either line is missing.
A wrong number is reported as "inconsistent" with a row number, never as a verdict on the file.

Cells that cannot be read raise LayoutNotRecognised with the row number, and the web app offers
manual entry instead. So does a table with text and a different number of columns that follows
the header: it is not ignored, because it could hold transactions. A PDF with no text raises
NoTextLayer. No AI.
"""

from __future__ import annotations

from collections.abc import Sequence

from parsers.bank_cells import CellError, clean, parse_amount, parse_balance, read_row
from parsers.common import ParseResult, StatementRow, reconcile
from parsers.errors import LayoutNotRecognised, NoTextLayer
from parsers.pdf import decrypt_pdf, read_pages

HEADER = ("date", "value date", "description", "reference", "debit", "credit", "balance")
_OPENING = ("balance brought forward", "opening balance")
_CLOSING = ("balance carried forward", "closing balance")

# What pdfplumber gives for each table: a list of rows, each a list of cells (text or None).
Tables = Sequence[Sequence[Sequence[str | None]]]


def _is_header(cells: Sequence[str]) -> bool:
    return tuple(cell.lower() for cell in cells) == HEADER


def _balance_line(cells: Sequence[str]) -> str | None:
    """Which balance line this is ("opening" or "closing"), or None for an ordinary transaction.

    The description must say so and the line must move no money: Debit and Credit empty or zero.
    A transaction that merely starts with "Opening balance ..." and has an amount is a row, and
    taking it for the opening line would drop it from the rows. An amount that cannot be read is
    not "no money" either, so the line stays a row and fails there, with its row number.
    """
    label = cells[2].lower()
    if label.startswith(_OPENING):
        which = "opening"
    elif label.startswith(_CLOSING):
        which = "closing"
    else:
        return None
    try:
        moves_money = parse_amount(cells[4]) != 0 or parse_amount(cells[5]) != 0
    except CellError:
        return None
    return None if moves_money else which


def _balance_of(cells: Sequence[str]) -> int:
    """The balance on an opening or closing line. It must be there."""
    try:
        balance = parse_balance(cells[6])
    except CellError:
        raise LayoutNotRecognised from None
    if balance is None:
        raise LayoutNotRecognised
    return balance


def parse_bank_tables(tables: Tables) -> ParseResult:
    """Turn the tables of a statement (one or more per page) into rows and a balance check."""
    rows: list[StatementRow] = []
    opening: int | None = None
    closing: int | None = None
    seen_header = False

    for table in tables:
        if not table:
            continue
        first = [clean(cell) for cell in table[0]]
        # A table is part of the statement if it starts with the header, or if the header was
        # seen already and it has the same number of columns (a page that does not repeat it).
        if not _is_header(first) and not (seen_header and len(first) == len(HEADER)):
            # Before the header this is a title or account box, and is ignored. After it, a table
            # with text in it and another shape could be transactions we cannot place, and
            # ignoring it would drop them without a word. Say so instead.
            if seen_header and any(clean(cell) for row in table for cell in row):
                raise LayoutNotRecognised(row_no=len(rows) + 1)
            continue
        seen_header = True
        for raw in table:
            cells = [clean(cell) for cell in raw]
            if _is_header(cells) or not any(cells):
                continue
            if len(cells) != len(HEADER):
                raise LayoutNotRecognised(row_no=len(rows) + 1)
            line = _balance_line(cells)
            if line == "opening":
                if opening is not None:
                    raise LayoutNotRecognised
                opening = _balance_of(cells)
            elif line == "closing":
                if closing is not None:
                    raise LayoutNotRecognised
                closing = _balance_of(cells)
            else:
                row_no = len(rows) + 1
                try:
                    rows.append(
                        read_row(
                            row_no,
                            day=cells[0],
                            description=cells[2],
                            reference=cells[3],
                            debit=cells[4],
                            credit=cells[5],
                            balance=cells[6],
                        )
                    )
                except CellError:
                    raise LayoutNotRecognised(row_no=row_no) from None

    if not seen_header or (not rows and opening is None and closing is None):
        raise LayoutNotRecognised
    return _result(rows, opening, closing)


def _result(rows: list[StatementRow], opening: int | None, closing: int | None) -> ParseResult:
    check = reconcile(rows)
    # Rows are in printed order. For a newest-first print, time runs from the bottom upwards.
    in_time = rows[::-1] if check.order == "newest_first" else rows

    broken = list(check.broken_row_nos)
    checked_links = check.checked_links
    if opening is not None and in_time:
        checked_links += 1
        oldest = in_time[0]
        if oldest.balance_cents != opening + oldest.paid_in_cents - oldest.withdrawn_cents:
            broken.append(oldest.row_no)

    totals_match: bool | None = None
    if opening is not None and closing is not None:
        sum_matches = opening + sum(r.paid_in_cents - r.withdrawn_cents for r in rows) == closing
        last_balance = in_time[-1].balance_cents if in_time else opening
        totals_match = sum_matches and last_balance == closing

    return ParseResult(
        rows=rows,
        skipped_rows=[],  # every bank line moved money, so none is skipped
        order=check.order,
        reconciled=not broken,
        first_mismatch_row_no=min(broken) if broken else None,
        broken_row_nos=sorted(set(broken)),
        checked_links=checked_links,
        totals_match=totals_match,
    )


def parse_bank_pdf(data: bytes, password: str | None) -> ParseResult:
    """Open the PDF (with the password, if it has one) and read its transaction table."""
    pages = read_pages(
        decrypt_pdf(data, password), lambda page: (bool(page.chars), page.extract_tables())
    )
    if not any(has_text for has_text, _ in pages):
        raise NoTextLayer
    return parse_bank_tables([table for _, tables in pages for table in tables])
