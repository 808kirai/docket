"""Synthetic bank statements in one generic layout (the layout the team chose for WP4).

Columns: Date | Value date | Description | Reference | Debit | Credit | Balance
  - dates print as DD-MMM-YYYY, amounts as KES with thousands commas (1,250,000.00)
  - Debit and Credit are both positive numbers; the Balance is the running balance after the row
  - an opening-balance row comes first and a closing-balance row last
  - descriptions run over two or three lines
  - the Balance column has a suffix style: plain (12,345.67), Cr (12,345.67 Cr), or Cr/Dr where
    Dr means overdrawn (1,200.00 Dr is a balance of -1,200.00)

The bank is invented ("Sample Retail Bank") and carries no logo. Every page says it is synthetic.
What varies is picked from the statement number so every case is guaranteed to appear.
"""

from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Any

from reportlab.platypus import Paragraph, Spacer

from generators import names
from generators.amounts import format_cents, kes
from generators.clock import day_text
from generators.pdfkit import (
    BODY_STYLE,
    TABLE_WIDTH,
    TITLE_STYLE,
    Pdf,
    build_pdf,
    check_fits,
    make_table,
    wrap_text,
)
from generators.rng import Rng

HEADER = ["Date", "Value date", "Description", "Reference", "Debit", "Credit", "Balance"]
WIDTHS = [52, 52, 144, 84, 62, 62, TABLE_WIDTH - 456]
DESCRIPTION_COLUMN = 2
RIGHT_ALIGNED = (4, 5, 6)

TARGET_ROWS = (10, 18, 28, 40, 55)
BALANCE_STYLES = ("plain", "cr", "cr_dr")  # picked by statement number % 3
OVERDRAWN = {2, 5}  # statement numbers whose balance goes below zero (they use the Cr/Dr style)
TAMPERED = {9}  # statement numbers with one wrong printed balance
ENCRYPTED_EVERY = 3  # statement numbers 0, 3, 6, 9 are password-protected

NARRATIVES = (
    "PAYMENT FOR SERVICES",
    "MONTHLY INSTALMENT",
    "INVOICE SETTLEMENT",
    "PERSONAL USE",
    "REFUND OF DEPOSIT",
    "SUPPLIER PAYMENT",
)


@dataclass(frozen=True)
class Kind:
    key: str
    credit: bool
    low_kes: int
    high_kes: int


CREDIT_KINDS = [
    (Kind("salary", True, 30_000, 180_000), 2),
    (Kind("transfer_in", True, 2_000, 400_000), 3),
    (Kind("cash_deposit", True, 1_000, 80_000), 2),
    (Kind("mobile_in", True, 500, 70_000), 3),
    (Kind("rtgs_in", True, 50_000, 900_000), 1),
]
DEBIT_KINDS = [
    (Kind("atm", False, 500, 20_000), 3),
    (Kind("pos", False, 100, 30_000), 4),
    (Kind("bill", False, 300, 40_000), 3),
    (Kind("standing_order", False, 5_000, 60_000), 2),
    (Kind("transfer_out", False, 1_000, 250_000), 3),
]
FEE_KINDS = {"atm": "ATM WITHDRAWAL FEE", "transfer_out": "TRANSFER FEE"}


@dataclass
class Row:
    number: int  # 1 = oldest; bank statements print oldest first, so this is also the row number
    day: date
    value_day: date
    description: str
    reference: str
    debit: int
    credit: int
    balance: int  # true balance after this row (negative means overdrawn)
    printed_balance: int = 0
    flags: list[str] = field(default_factory=list)
    charge_for_number: int | None = None


def _description(rng: Rng, key: str) -> str:
    if key == "salary":
        return f"SALARY CREDIT {names.utility(rng)} PAYROLL"
    if key == "transfer_in":
        return f"FUNDS TRANSFER FROM {names.person(rng)} {rng.choice(NARRATIVES)}"
    if key == "cash_deposit":
        return f"CASH DEPOSIT AT BRANCH DEPOSITOR {names.person(rng)}"
    if key == "mobile_in":
        return f"MOBILE MONEY TO BANK {names.masked_phone(rng)} {rng.choice(NARRATIVES)}"
    if key == "rtgs_in":
        return f"RTGS CREDIT FROM {names.utility(rng)} {rng.choice(NARRATIVES)}"
    if key == "atm":
        return f"ATM WITHDRAWAL SAMPLE ATM {names.digits(rng, 4)}"
    if key == "pos":
        return f"POS PURCHASE {names.shop(rng)} {rng.choice(NARRATIVES)}"
    if key == "bill":
        return f"BILL PAYMENT {names.utility(rng)} ACC {names.digits(rng, 8)}"
    if key == "standing_order":
        return f"STANDING ORDER TO {names.person(rng)} MONTHLY RENT"
    return f"FUNDS TRANSFER TO {names.person(rng)} {rng.choice(NARRATIVES)}"


def _build_rows(rng: Rng, number: int, opening: int, first_day: date) -> list[Row]:
    target = TARGET_ROWS[number % len(TARGET_ROWS)]
    overdraw_at = target // 2 if number in OVERDRAWN else None
    overdrawn_once = False
    rows: list[Row] = []
    balance = opening
    day = first_day
    used: set[str] = set()

    def new_reference() -> str:
        while True:
            reference = "SY" + rng.text(
                "ABCDEFGHJKLMNPQRSTUVWXYZ0123456789", 10
            )  # "SY" marks it synthetic
            if reference not in used:
                used.add(reference)
                return reference

    def add(**values: Any) -> Row:
        row = Row(number=len(rows) + 1, **values)
        rows.append(row)
        return row

    while len(rows) < target:
        day += timedelta(days=rng.between(0, 3))
        value_day = day + timedelta(days=rng.choice((0, 0, 0, 1, 2)))
        reference = new_reference()

        if overdraw_at is not None and not overdrawn_once and len(rows) >= overdraw_at:
            # Spend more than the account holds, so the balance goes below zero (once).
            overdrawn_once = True
            amount = balance + kes(rng.between(1_000, 20_000), rng.choice((0, 50)))
            balance -= amount
            add(
                day=day,
                value_day=value_day,
                description=_description(rng, "transfer_out"),
                reference=reference,
                debit=amount,
                credit=0,
                balance=balance,
                flags=["overdrawn"],
            )
            continue

        want_credit = balance < kes(3_000) or rng.chance(0.35)
        kind = rng.weighted(CREDIT_KINDS if want_credit else DEBIT_KINDS)
        amount = kes(rng.between(kind.low_kes, kind.high_kes), rng.choice((0, 0, 25, 50)))
        fee = kes(rng.between(20, 150)) if kind.key in FEE_KINDS and rng.chance(0.6) else 0
        if not kind.credit and balance >= 0 and amount + fee > balance:
            kind = CREDIT_KINDS[1][0]  # not enough money: this one becomes a transfer in
            amount, fee = kes(rng.between(kind.low_kes, kind.high_kes)), 0
        description = _description(rng, kind.key)

        if kind.credit:
            balance += amount
            add(
                day=day,
                value_day=value_day,
                description=description,
                reference=reference,
                debit=0,
                credit=amount,
                balance=balance,
            )
        else:
            balance -= amount
            main = add(
                day=day,
                value_day=value_day,
                description=description,
                reference=reference,
                debit=amount,
                credit=0,
                balance=balance,
            )
            if fee:
                balance -= fee
                add(
                    day=day,
                    value_day=value_day,
                    description=FEE_KINDS[kind.key],
                    reference=reference,
                    debit=fee,
                    credit=0,
                    balance=balance,
                    flags=["charge_row"],
                    charge_for_number=main.number,
                )
    return rows


def _balance_text(style: str, cents: int) -> str:
    if style == "plain":
        if cents < 0:
            raise ValueError("A plain-style balance cannot be negative")
        return format_cents(cents)
    if style == "cr":
        if cents < 0:
            raise ValueError("A Cr-style balance cannot be negative")
        return f"{format_cents(cents)} Cr"
    return f"{format_cents(-cents)} Dr" if cents < 0 else f"{format_cents(cents)} Cr"


def _balance_breaks(opening: int, rows: list[Row]) -> list[int]:
    """Row numbers whose printed balance is not the previous printed balance + credit - debit."""
    breaks: list[int] = []
    previous = opening
    for row in rows:
        if row.printed_balance != previous + row.credit - row.debit:
            breaks.append(row.number)
        previous = row.printed_balance
    return breaks


def build_bank(seed: int, number: int) -> tuple[Pdf, dict[str, Any]]:
    """Build statement `number` (0-based). Returns the PDF and its ground truth."""
    rng = Rng(seed, "bank", number)
    balance_style = BALANCE_STYLES[number % len(BALANCE_STYLES)]
    zero_cells = (number // 2) % 2 == 1
    encrypted = number % ENCRYPTED_EVERY == 0
    first_day = date(2025, 1, 2) + timedelta(days=rng.between(0, 600))
    opening = kes(rng.between(2_000, 300_000), rng.choice((0, 25, 50)))

    rows = _build_rows(rng, number, opening, first_day)
    for row in rows:
        row.printed_balance = row.balance
    if number in TAMPERED:
        victim = rows[len(rows) // 2]
        victim.printed_balance = victim.balance + kes(rng.between(500, 5_000))
        victim.flags.append("tampered_balance")
    breaks = _balance_breaks(opening, rows)

    closing = rows[-1].balance
    period_end = rows[-1].day + timedelta(days=rng.between(0, 10))
    total_debits = sum(row.debit for row in rows)
    total_credits = sum(row.credit for row in rows)

    def amount_cell(cents: int) -> str:
        return format_cents(cents) if cents else ("0.00" if zero_cells else "")

    opening_text = _balance_text(balance_style, opening)
    closing_text = _balance_text(balance_style, closing)
    table_rows: list[list[str]] = [
        list(HEADER),
        [day_text(first_day), "", "Balance brought forward", "", "", "", opening_text],
    ]
    truth_rows: list[dict[str, Any]] = []
    for row in rows:
        lines = wrap_text(row.description, WIDTHS[DESCRIPTION_COLUMN])
        balance_text = _balance_text(balance_style, row.printed_balance)
        cells = [
            day_text(row.day),
            day_text(row.value_day),
            "\n".join(lines),
            row.reference,
            amount_cell(row.debit),
            amount_cell(row.credit),
            balance_text,
        ]
        for column, cell in enumerate(cells):
            if column != DESCRIPTION_COLUMN:
                check_fits(cell, WIDTHS[column])
        table_rows.append(cells)
        truth_rows.append(
            {
                "row_no": row.number,
                "date": row.day.isoformat(),
                "value_date": row.value_day.isoformat(),
                "description": row.description,
                "description_lines": lines,
                "reference": row.reference,
                "debit_cents": row.debit,
                "credit_cents": row.credit,
                "printed_balance_cents": row.printed_balance,
                "printed_balance_text": balance_text,
                "true_balance_cents": row.balance,
                "flags": row.flags,
                "charge_for_row_no": row.charge_for_number,
            }
        )
    table_rows.append(
        [day_text(period_end), "", "Balance carried forward", "", "", "", closing_text]
    )
    for cell in (opening_text, closing_text):
        check_fits(cell, WIDTHS[6])

    account_name = names.person(rng)
    account_number = "SYN" + names.digits(rng, 7)
    password = names.password(rng) if encrypted else None
    wrong_password = names.password(rng) if encrypted else None
    owner_password = names.password(rng)

    story: list[Any] = [
        Paragraph("SAMPLE RETAIL BANK - ACCOUNT STATEMENT", TITLE_STYLE),
        Paragraph(f"Account Name: {account_name}", BODY_STYLE),
        Paragraph(f"Account Number: {account_number}", BODY_STYLE),
        Paragraph("Branch: Sample Branch      Currency: KES", BODY_STYLE),
        Paragraph(f"Statement Period: {day_text(first_day)} to {day_text(period_end)}", BODY_STYLE),
        Spacer(1, 8),
        make_table(table_rows, WIDTHS, right_aligned=RIGHT_ALIGNED),
        Spacer(1, 6),
        Paragraph(
            f"Total debits: {format_cents(total_debits)}      "
            f"Total credits: {format_cents(total_credits)}",
            BODY_STYLE,
        ),
    ]
    pdf = build_pdf(
        story,
        title=f"Synthetic statement bank-{number + 1:03d}",
        user_password=password,
        owner_password=owner_password,
    )

    cases = [f"balance_{balance_style}", "zero_cells" if zero_cells else "blank_cells"]
    cases.append("encrypted" if encrypted else "unencrypted")
    if pdf.pages > 1:
        cases.append("multi_page")
    if any(len(row["description_lines"]) > 1 for row in truth_rows):
        cases.append("multi_line_description")
    if any(row.balance < 0 for row in rows):
        cases.append("overdrawn")
    if any(row.charge_for_number for row in rows):
        cases.append("charge_rows_share_reference")
    if number in TAMPERED:
        cases.append("tampered_balance")

    truth: dict[str, Any] = {
        "schema_version": 1,
        "kind": "bank",
        "id": f"bank-{number + 1:03d}",
        "seed": seed,
        "synthetic": True,
        "currency": "KES",
        "encrypted": encrypted,
        "password": password,
        "wrong_password": wrong_password,
        "balance_style": balance_style,
        "empty_cell_style": "zero" if zero_cells else "blank",
        "columns": HEADER,
        "page_count": pdf.pages,
        "account_name": account_name,
        "account_number": account_number,
        "period_start": first_day.isoformat(),
        "period_end": period_end.isoformat(),
        "opening_balance_cents": opening,
        "opening_balance_text": opening_text,
        "closing_balance_cents": closing,
        "closing_balance_text": closing_text,
        "total_debits_cents": total_debits,
        "total_credits_cents": total_credits,
        "reconciles": not breaks,
        "balance_break_row_nos": breaks,
        "cases": cases,
        "rows": truth_rows,
    }
    return pdf, truth
