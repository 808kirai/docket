"""One statement written by hand: what is printed, and the rows a correct parser must return.

Invented names and numbers only. The expected values below are typed out, not computed, so the
parser is checked against an independent reading of the same statement.

Money check by hand (oldest first), opening balance 12,350.50:
  +850,000.00 -> 862,350.50 | -300,000.00 -> 562,350.50 | -105.00 -> 562,245.50
  failed row (no money moved) | -20,000.00 -> 542,245.50 | +5,000.00 -> 547,245.50
Paid in 855,000.00 and paid out 320,105.00 across the completed rows.
"""

from __future__ import annotations

from datetime import UTC, date, datetime

from parsers.common import StatementRow

PASSWORD = "482913"
SUMMARY = ("855,000.00", "320,105.00")

# As printed, newest first. Times are Nairobi time.
PRINTED: list[dict[str, str]] = [
    {
        "receipt": "SKC1J2H3G4",
        "time": "2024-03-07 00:15:30",
        "details": "Funds received from - 2547***404 PETER MAINA",
        "status": "Completed",
        "paid_in": "5,000.00",
        "withdrawn": "",
        "balance": "547,245.50",
    },
    {
        "receipt": "SKB7M8L9K0",
        "time": "2024-03-06 08:30:00",
        "details": "Withdraw Cash at Agent 456789 - MAMA NJERI SHOP",
        "status": "Completed",
        "paid_in": "",
        "withdrawn": "20,000.00",
        "balance": "542,245.50",
    },
    {
        "receipt": "SKB3Q4P5N6",
        "time": "2024-03-05 14:02:11",
        "details": "Merchant Payment to 5012345 - KITENGELA HARDWARE",
        "status": "Failed",
        "paid_in": "",
        "withdrawn": "1,250.00",
        "balance": "562,245.50",
    },
    {
        "receipt": "SKA9T0S1R2",
        "time": "2024-03-04 09:20:03",
        "details": "Customer Transfer of Funds Charge",
        "status": "Completed",
        "paid_in": "",
        "withdrawn": "105.00",
        "balance": "562,245.50",
    },
    {
        "receipt": "SKA5W6V7U8",
        "time": "2024-03-04 09:20:03",
        "details": (
            "Customer Transfer to - 2547***202 BRIAN KIPKEMBOI MUTAI PLOT 14 KITENGELA "
            "BALANCE OF PURCHASE PRICE"
        ),
        "status": "Completed",
        "paid_in": "",
        "withdrawn": "300,000.00",
        "balance": "562,350.50",
    },
    {
        "receipt": "SKA1X2Y3Z4",
        "time": "2024-03-04 09:12:45",
        "details": "Funds received from - 2547***101 AMINA JUMA OTIENO",
        "status": "Completed",
        "paid_in": "850,000.00",
        "withdrawn": "",
        "balance": "862,350.50",
    },
]


def _row(**kwargs: object) -> StatementRow:
    return StatementRow(**kwargs)  # type: ignore[arg-type]


# Row 3 (the failed payment) is skipped, so it is not here; it keeps its row number below.
EXPECTED_ROWS: list[StatementRow] = [
    _row(
        row_no=1,
        receipt_no="SKC1J2H3G4",
        # 00:15 in Nairobi is still the 7th, though it is 21:15 UTC on the 6th.
        occurred_on=date(2024, 3, 7),
        completed_at=datetime(2024, 3, 6, 21, 15, 30, tzinfo=UTC),
        details="Funds received from - 2547***404 PETER MAINA",
        status="Completed",
        paid_in_cents=500_000,
        withdrawn_cents=0,
        balance_cents=54_724_550,
        counterparty="2547***404 PETER MAINA",
    ),
    _row(
        row_no=2,
        receipt_no="SKB7M8L9K0",
        occurred_on=date(2024, 3, 6),
        completed_at=datetime(2024, 3, 6, 5, 30, 0, tzinfo=UTC),
        details="Withdraw Cash at Agent 456789 - MAMA NJERI SHOP",
        status="Completed",
        paid_in_cents=0,
        withdrawn_cents=2_000_000,
        balance_cents=54_224_550,
        counterparty="MAMA NJERI SHOP",
    ),
    _row(
        row_no=4,
        receipt_no="SKA9T0S1R2",
        occurred_on=date(2024, 3, 4),
        completed_at=datetime(2024, 3, 4, 6, 20, 3, tzinfo=UTC),
        details="Customer Transfer of Funds Charge",
        status="Completed",
        paid_in_cents=0,
        withdrawn_cents=10_500,
        balance_cents=56_224_550,
        counterparty=None,
    ),
    _row(
        row_no=5,
        receipt_no="SKA5W6V7U8",
        occurred_on=date(2024, 3, 4),
        completed_at=datetime(2024, 3, 4, 6, 20, 3, tzinfo=UTC),
        details=(
            "Customer Transfer to - 2547***202 BRIAN KIPKEMBOI MUTAI PLOT 14 KITENGELA "
            "BALANCE OF PURCHASE PRICE"
        ),
        status="Completed",
        paid_in_cents=0,
        withdrawn_cents=30_000_000,
        balance_cents=56_235_050,
        counterparty=(
            "2547***202 BRIAN KIPKEMBOI MUTAI PLOT 14 KITENGELA BALANCE OF PURCHASE PRICE"
        ),
    ),
    _row(
        row_no=6,
        receipt_no="SKA1X2Y3Z4",
        occurred_on=date(2024, 3, 4),
        completed_at=datetime(2024, 3, 4, 6, 12, 45, tzinfo=UTC),
        details="Funds received from - 2547***101 AMINA JUMA OTIENO",
        status="Completed",
        paid_in_cents=85_000_000,
        withdrawn_cents=0,
        balance_cents=86_235_050,
        counterparty="2547***101 AMINA JUMA OTIENO",
    ),
]

EXPECTED_SKIPPED: list[StatementRow] = [
    _row(
        row_no=3,
        receipt_no="SKB3Q4P5N6",
        occurred_on=date(2024, 3, 5),
        completed_at=datetime(2024, 3, 5, 11, 2, 11, tzinfo=UTC),
        details="Merchant Payment to 5012345 - KITENGELA HARDWARE",
        status="Failed",
        paid_in_cents=0,
        withdrawn_cents=125_000,
        balance_cents=56_224_550,
        counterparty="KITENGELA HARDWARE",
    ),
]
