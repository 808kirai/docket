"""Read one bank-statement line from text: the cells of a printed row, or what a person typed.

The bank parser and manual entry both come through here, so the same text always gives the same
StatementRow. Amounts are exact integer cents (parsers.money), never floats. No AI.

Bank rules (the one supported layout: Date | Value date | Description | Reference | Debit | Credit
| Balance):
  - occurred_on is the transaction Date. The bank prints no time, so completed_at stays None.
  - Debit is withdrawn_cents and Credit is paid_in_cents. Both are printed unsigned.
  - A Cr or Dr suffix on the balance sets its sign: "223.75 Dr" is -22375. No suffix is positive.
  - The Reference goes in receipt_no. The Value date has no field and is not kept.
"""

from __future__ import annotations

import re
from datetime import date

from pydantic import ValidationError

from parsers.common import StatementRow
from parsers.money import MoneyError, parse_amount_cents, parse_cents

# English month names, whatever language the computer is set to. Digits are ASCII only.
_MONTHS = {
    name: number
    for number, name in enumerate(
        ("jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"),
        start=1,
    )
}
_STATEMENT_DATE = re.compile(r"([0-9]{1,2})-([A-Za-z]{3})-([0-9]{4})")  # 03-Jun-2025
_ISO_DATE = re.compile(r"([0-9]{4})-([0-9]{2})-([0-9]{2})")  # 2025-06-03
_SUFFIX = re.compile(r"\s*(cr|dr)\s*$", re.IGNORECASE)


class CellError(ValueError):
    """A cell cannot be read. The message never quotes the text, so it is safe to log."""


def clean(text: str | None) -> str:
    """Trim, and turn any run of spaces and line breaks (wrapped text) into a single space."""
    return " ".join((text or "").split())


def parse_date(text: str) -> date:
    """'03-Jun-2025' (as printed) or '2025-06-03' (ISO). Anything else, or a day that does not
    exist, is an error."""
    text = text.strip()
    try:
        if match := _STATEMENT_DATE.fullmatch(text):
            return date(int(match[3]), _MONTHS[match[2].lower()], int(match[1]))
        if match := _ISO_DATE.fullmatch(text):
            return date(int(match[1]), int(match[2]), int(match[3]))
    except (KeyError, ValueError):
        pass
    raise CellError("not a date")


def parse_balance(text: str) -> int | None:
    """'1,234.50' and '1,234.50 Cr' are 123450. '1,234.50 Dr' and '-1,234.50' are -123450.
    An empty cell is None (no balance printed)."""
    text = clean(text)
    if not text:
        return None
    suffix = _SUFFIX.search(text)
    try:
        cents = parse_cents(text[: suffix.start()] if suffix else text)
    except MoneyError:
        raise CellError("not a balance") from None
    if suffix:
        if cents < 0:
            raise CellError("a Cr or Dr balance is not also signed")
        if suffix[1].lower() == "dr":
            cents = -cents
    return cents


def parse_amount(text: str) -> int:
    """A Debit or Credit cell. Empty is 0. A sign is an error here: parse_amount_cents would drop
    it silently, but a bank prints these columns unsigned, so a sign means something is wrong."""
    text = clean(text)
    if text[:1] in ("-", "+", "\N{MINUS SIGN}"):
        raise CellError("an amount here is never signed")
    try:
        return parse_amount_cents(text)
    except MoneyError:
        raise CellError("not an amount") from None


def read_row(
    row_no: int,
    *,
    day: str,
    description: str,
    reference: str,
    debit: str,
    credit: str,
    balance: str,
) -> StatementRow:
    """One transaction line. Raises CellError, which the caller turns into the right DocsvcError."""
    try:
        return StatementRow(
            row_no=row_no,
            receipt_no=clean(reference) or None,
            occurred_on=parse_date(day),
            completed_at=None,
            details=clean(description),
            status=None,
            paid_in_cents=parse_amount(credit),
            withdrawn_cents=parse_amount(debit),
            balance_cents=parse_balance(balance),
            counterparty=None,
        )
    except ValidationError:
        raise CellError("a value is out of range") from None
