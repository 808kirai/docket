"""Hand-written golden data for WP4: one bank statement and the same transactions typed by hand.

Nothing here comes from the parser. The rows were copied by hand from the ground-truth file of
generated statement `bank-001` (seed 20261201) before any parser code existed, and the manual
entries below were typed by hand from the same ten printed lines. If a test using this data
fails, the parser is wrong, not the data. Never change a value here to make a test pass.
"""

from datetime import date

from parsers.common import StatementRow

GOLDEN_STATEMENT_ID = "bank-001"
GOLDEN_OPENING_CENTS = 27_871_050  # 278,710.50
GOLDEN_CLOSING_CENTS = 27_307_250  # 273,072.50


def bank_row(
    row_no: int,
    reference: str,
    day: date,
    details: str,
    *,
    paid_in: int = 0,
    withdrawn: int = 0,
    balance: int,
) -> StatementRow:
    """A bank row as the parser must give it: no status, no time of day, no counterparty."""
    return StatementRow(
        row_no=row_no,
        receipt_no=reference,
        occurred_on=day,
        completed_at=None,
        details=details,
        status=None,
        paid_in_cents=paid_in,
        withdrawn_cents=withdrawn,
        balance_cents=balance,
        counterparty=None,
    )


GOLDEN_ROWS = [
    bank_row(1, "SYS1402140FZ", date(2026, 7, 28),
             "STANDING ORDER TO NIKEMBI CHIBE MONTHLY RENT",
             withdrawn=2_385_000, balance=25_486_050),
    bank_row(2, "SY6PUWUQ2NPQ", date(2026, 7, 28),
             "SALARY CREDIT SAMPLE MEMA WATER CO PAYROLL",
             paid_in=3_940_250, balance=29_426_300),
    bank_row(3, "SY26N7450D9H", date(2026, 7, 29),
             "STANDING ORDER TO WOBUBA KOLI MONTHLY RENT",
             withdrawn=5_945_300, balance=23_481_000),
    bank_row(4, "SYQZ5UTCL1SL", date(2026, 7, 31),
             "ATM WITHDRAWAL SAMPLE ATM 6993",
             withdrawn=1_413_325, balance=22_067_675),
    bank_row(5, "SYQZ5UTCL1SL", date(2026, 7, 31),
             "ATM WITHDRAWAL FEE",
             withdrawn=7_300, balance=22_060_375),
    bank_row(6, "SYZGAL17W7SF", date(2026, 7, 31),
             "ATM WITHDRAWAL SAMPLE ATM 1931",
             withdrawn=914_000, balance=21_146_375),
    bank_row(7, "SYF33351RE37", date(2026, 8, 1),
             "FUNDS TRANSFER FROM MBITO WOKWO MONTHLY INSTALMENT",
             paid_in=26_866_225, balance=48_012_600),
    bank_row(8, "SY72SP0FVC4N", date(2026, 8, 2),
             "POS PURCHASE SAMPLE NONDI GROCERS SUPPLIER PAYMENT",
             withdrawn=614_200, balance=47_398_400),
    bank_row(9, "SYY0P73277G6", date(2026, 8, 5),
             "FUNDS TRANSFER TO BIMBE NUKWOLU PERSONAL USE",
             withdrawn=20_077_150, balance=27_321_250),
    bank_row(10, "SYY0P73277G6", date(2026, 8, 5),
             "TRANSFER FEE",
             withdrawn=14_000, balance=27_307_250),
]  # fmt: skip

# The same ten transactions as a person would type them, one dict per printed line.
# Keys: date, description, reference, debit, credit, balance (all text, as typed).
GOLDEN_MANUAL_ENTRIES = [
    {"date": "28-Jul-2026", "description": "STANDING ORDER TO NIKEMBI CHIBE MONTHLY RENT",
     "reference": "SYS1402140FZ", "debit": "23,850.00", "credit": "", "balance": "254,860.50"},
    {"date": "28-Jul-2026", "description": "SALARY CREDIT SAMPLE MEMA WATER CO PAYROLL",
     "reference": "SY6PUWUQ2NPQ", "debit": "", "credit": "39,402.50", "balance": "294,263.00"},
    {"date": "29-Jul-2026", "description": "STANDING ORDER TO WOBUBA KOLI MONTHLY RENT",
     "reference": "SY26N7450D9H", "debit": "59,453.00", "credit": "", "balance": "234,810.00"},
    {"date": "31-Jul-2026", "description": "ATM WITHDRAWAL SAMPLE ATM 6993",
     "reference": "SYQZ5UTCL1SL", "debit": "14,133.25", "credit": "", "balance": "220,676.75"},
    {"date": "31-Jul-2026", "description": "ATM WITHDRAWAL FEE",
     "reference": "SYQZ5UTCL1SL", "debit": "73.00", "credit": "", "balance": "220,603.75"},
    {"date": "31-Jul-2026", "description": "ATM WITHDRAWAL SAMPLE ATM 1931",
     "reference": "SYZGAL17W7SF", "debit": "9,140.00", "credit": "", "balance": "211,463.75"},
    {"date": "01-Aug-2026", "description": "FUNDS TRANSFER FROM MBITO WOKWO MONTHLY INSTALMENT",
     "reference": "SYF33351RE37", "debit": "", "credit": "268,662.25", "balance": "480,126.00"},
    {"date": "02-Aug-2026", "description": "POS PURCHASE SAMPLE NONDI GROCERS SUPPLIER PAYMENT",
     "reference": "SY72SP0FVC4N", "debit": "6,142.00", "credit": "", "balance": "473,984.00"},
    {"date": "05-Aug-2026", "description": "FUNDS TRANSFER TO BIMBE NUKWOLU PERSONAL USE",
     "reference": "SYY0P73277G6", "debit": "200,771.50", "credit": "", "balance": "273,212.50"},
    {"date": "05-Aug-2026", "description": "TRANSFER FEE",
     "reference": "SYY0P73277G6", "debit": "140.00", "credit": "", "balance": "273,072.50"},
]  # fmt: skip

# The user marks four of the ten rows as part of the money trail and says which way each moved.
GOLDEN_DIRECTIONS = {
    1: "advocate_to_third_party",
    2: "client_to_advocate",
    7: "third_party_to_advocate",
    9: "advocate_to_client",
}

# The ledger rows those choices must produce, typed by hand:
# (occurred_on, amount_cents, direction, row_no), in row order.
GOLDEN_LEDGER = [
    (date(2026, 7, 28), 2_385_000, "advocate_to_third_party", 1),
    (date(2026, 7, 28), 3_940_250, "client_to_advocate", 2),
    (date(2026, 8, 1), 26_866_225, "third_party_to_advocate", 7),
    (date(2026, 8, 5), 20_077_150, "advocate_to_client", 9),
]
