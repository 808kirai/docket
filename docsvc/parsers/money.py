"""Money as integer cents (KES). Never floats: amounts are read from text with string maths."""

from __future__ import annotations

import re

# The largest value a JavaScript number holds exactly (Number.MAX_SAFE_INTEGER). The web app reads
# these cents as numbers, so a bigger amount would silently lose digits there.
MAX_CENTS = 9_007_199_254_740_991

# 1,234.50 | 1234.5 | 1234 | -1,500.00. Digits are ASCII only, so no other script's digits get in.
_AMOUNT = re.compile(
    r"(?P<sign>[+-]?)(?P<whole>[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\.(?P<frac>[0-9]{1,2}))?"
)


class MoneyError(ValueError):
    """The text is not an amount we can read exactly."""


def parse_cents(text: str) -> int:
    """'1,234.50' -> 123450. Keeps the sign ('-1,500.00' -> -150000). Raises MoneyError."""
    cleaned = text.strip().replace("−", "-").replace(" ", "")
    match = _AMOUNT.fullmatch(cleaned)
    if match is None:
        raise MoneyError("not an amount")
    whole = int(match["whole"].replace(",", ""))
    frac = int((match["frac"] or "").ljust(2, "0"))
    cents = whole * 100 + frac
    if cents > MAX_CENTS:
        raise MoneyError("amount too large")
    return -cents if match["sign"] == "-" else cents


def parse_amount_cents(text: str) -> int:
    """For the Paid In and Withdrawn columns: the column gives the direction, so the sign is
    dropped (emailed PDFs print withdrawals as -1,500.00, app PDFs as 1,500.00). An empty cell
    is zero. Reconciliation catches a wrong amount."""
    if not text.strip():
        return 0
    return abs(parse_cents(text))


def format_cents(cents: int) -> str:
    """123450 -> '1,234.50'. The reverse of parse_cents, used by tests and generators."""
    sign = "-" if cents < 0 else ""
    whole, frac = divmod(abs(cents), 100)
    return f"{sign}{whole:,}.{frac:02d}"
