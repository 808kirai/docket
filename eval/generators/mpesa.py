"""Synthetic M-Pesa-style statements: seven columns, encrypted, awkward on purpose.

Columns: Receipt No. | Completion Time | Details | Transaction Status | Paid In | Withdrawn |
Balance.
Nothing here carries a Safaricom or M-Pesa logo or name, and every page says it is synthetic.

What varies between statements. It is picked from the statement number, never left to chance, so
every awkward case is guaranteed to appear:
  - printed order: oldest first or newest first
  - Withdrawn style: 1,500.00 (app style) or -1,500.00 (emailed style)
  - empty Paid In / Withdrawn cells: blank or 0.00
  - length: 14 to 110 rows, so some statements run over several pages with the header repeated
  - a Failed row that must not count toward the balance
  - charge rows that share their transaction's receipt number
  - a tampered balance: one printed balance was changed, so the statement does not reconcile
"""

from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from typing import Any

from reportlab.platypus import Paragraph, Spacer

from generators import names
from generators.amounts import format_cents, kes
from generators.clock import local_text, long_day_text, utc_text
from generators.pdfkit import (
    BODY_STYLE,
    HEADING_STYLE,
    TABLE_WIDTH,
    TITLE_STYLE,
    Pdf,
    build_pdf,
    check_fits,
    make_table,
    wrap_text,
)
from generators.rng import Rng

HEADER = [
    "Receipt No.",
    "Completion Time",
    "Details",
    "Transaction\nStatus",
    "Paid In",
    "Withdrawn",
    "Balance",
]
WIDTHS = [72, 84, 136, 52, 58, 66, TABLE_WIDTH - 468]
DETAILS_COLUMN = 2
RIGHT_ALIGNED = (4, 5, 6)

TARGET_ROWS = (14, 30, 48, 72, 110)  # rows per statement, picked by statement number
TAMPERED = {5: "middle", 22: "last"}  # statement number -> which counted row gets a wrong balance
SUMMARY_HEADER = ["Transaction Type", "Paid In", "Paid Out"]
SUMMARY_WIDTHS = [220, 90, 90]
CHARGES_LABEL = "Charges"


@dataclass(frozen=True)
class Kind:
    key: str
    label: str  # name used in the SUMMARY table
    money_in: bool
    low_kes: int
    high_kes: int
    charge_label: str | None  # when set, a separate charge row follows the transaction


KINDS = {
    kind.key: kind
    for kind in (
        Kind("send_money", "Send Money", False, 50, 40_000, "Customer Transfer Charge"),
        Kind("paybill", "Pay Bill", False, 100, 60_000, "Pay Bill Charge"),
        Kind("buy_goods", "Buy Goods", False, 20, 15_000, None),
        Kind("withdraw_cash", "Withdraw Cash", False, 200, 20_000, "Withdraw Cash Charge"),
        Kind("airtime", "Airtime", False, 10, 1_000, None),
        Kind("received", "Receive Money", True, 100, 120_000, None),
        Kind("deposit", "Cash Deposit", True, 500, 50_000, None),
        Kind("business_payment", "Business Payment Received", True, 1_000, 850_000, None),
    )
}
OUT_KINDS = [
    ("send_money", 5),
    ("paybill", 3),
    ("buy_goods", 4),
    ("withdraw_cash", 2),
    ("airtime", 1),
]
IN_KINDS = [("received", 4), ("deposit", 1), ("business_payment", 1)]


@dataclass
class Row:
    seq: int  # true order of posting, 1 = oldest
    receipt: str
    moment: datetime  # Nairobi wall-clock time
    details: str
    status: str
    kind: str  # a key of KINDS, or "charge"
    paid_in: int
    withdrawn: int
    balance: int  # true balance after this row
    printed_balance: int = 0
    flags: list[str] = field(default_factory=list)
    charge_for_seq: int | None = None

    @property
    def counts(self) -> bool:
        """Only Completed rows move the balance."""
        return self.status == "Completed"


@dataclass(frozen=True)
class Style:
    """How this statement prints its numbers."""

    negative_withdrawn: bool  # -1,500.00 instead of 1,500.00
    zero_cells: bool  # 0.00 instead of an empty cell

    def paid_in(self, cents: int) -> str:
        return format_cents(cents) if cents else self._empty()

    def withdrawn(self, cents: int) -> str:
        if not cents:
            return self._empty()
        return format_cents(-cents if self.negative_withdrawn else cents)

    def _empty(self) -> str:
        return "0.00" if self.zero_cells else ""


def _details_text(rng: Rng, key: str) -> str:
    if key == "send_money":
        return f"Customer Transfer to - {names.masked_phone(rng)} {names.person(rng)}"
    if key == "received":
        return f"Funds received from - {names.masked_phone(rng)} {names.person(rng)}"
    if key == "paybill":
        return (
            f"Pay Bill to {names.digits(rng, 6)} - {names.utility(rng)} Acc. {names.digits(rng, 8)}"
        )
    if key == "buy_goods":
        return f"Merchant Payment to {names.digits(rng, 6)} - {names.shop(rng)}"
    if key == "withdraw_cash":
        return f"Withdraw Cash at Agent {names.digits(rng, 6)} - {names.shop(rng)} AGENT"
    if key == "deposit":
        return f"Deposit of Funds at Agent {names.digits(rng, 6)} - {names.shop(rng)} AGENT"
    if key == "business_payment":
        return f"Business Payment from {names.digits(rng, 6)} - {names.utility(rng)} via API."
    return "Airtime Purchase"


def _charge_cents(amount: int) -> int:
    """An invented charge: a few shillings, growing slowly with the amount. Not any real tariff."""
    return kes(5 + min(amount // kes(500), 100))


def _build_rows(rng: Rng, number: int, opening: int, start: datetime) -> list[Row]:
    """Make the transactions in true (oldest-first) order, with exact integer balances."""
    target = TARGET_ROWS[number % len(TARGET_ROWS)]
    failed_left = (1 + number % 2) if number % 3 == 1 else 0
    rows: list[Row] = []
    balance = opening
    moment = start
    used: set[str] = set()

    def new_receipt() -> str:
        while True:
            receipt = "ZZ" + rng.text(
                "ABCDEFGHJKLMNPQRSTUVWXYZ0123456789", 8
            )  # "ZZ" marks it synthetic
            if receipt not in used:
                used.add(receipt)
                return receipt

    def add(**values: Any) -> Row:
        row = Row(seq=len(rows) + 1, **values)
        rows.append(row)
        return row

    while len(rows) < target or failed_left > 0:
        moment += timedelta(minutes=rng.between(20, 1500), seconds=rng.between(0, 59))
        want_in = balance < kes(2_000) or rng.chance(0.3)
        key = rng.weighted(IN_KINDS if want_in else OUT_KINDS)
        kind = KINDS[key]
        amount = kes(rng.between(kind.low_kes, kind.high_kes), rng.choice((0, 0, 0, 50)))
        charge = _charge_cents(amount) if kind.charge_label else 0
        if not kind.money_in and amount + charge > balance:
            key = "received"  # not enough money: this one turns into money coming in
            kind = KINDS[key]
            amount = kes(rng.between(kind.low_kes, kind.high_kes))
            charge = 0
        receipt = new_receipt()
        details = _details_text(rng, key)

        if failed_left > 0 and not kind.money_in and rng.chance(0.15):
            # A transaction that failed: the amount is listed, but the balance does not move.
            failed_left -= 1
            add(
                receipt=receipt,
                moment=moment,
                details=details,
                status="Failed",
                kind=key,
                paid_in=0,
                withdrawn=amount,
                balance=balance,
                flags=["not_completed"],
            )
        elif kind.money_in:
            balance += amount
            add(
                receipt=receipt,
                moment=moment,
                details=details,
                status="Completed",
                kind=key,
                paid_in=amount,
                withdrawn=0,
                balance=balance,
            )
        else:
            balance -= amount
            main = add(
                receipt=receipt,
                moment=moment,
                details=details,
                status="Completed",
                kind=key,
                paid_in=0,
                withdrawn=amount,
                balance=balance,
            )
            if kind.charge_label:
                balance -= charge
                add(
                    receipt=receipt,
                    moment=moment,
                    details=kind.charge_label,
                    status="Completed",
                    kind="charge",
                    paid_in=0,
                    withdrawn=charge,
                    balance=balance,
                    flags=["charge_row"],
                    charge_for_seq=main.seq,
                )
    return rows


def _tamper(rng: Rng, rows: list[Row], where: str) -> None:
    """Change one printed balance, the way someone editing a PDF would."""
    counted = [row for row in rows if row.counts]
    victim = counted[len(counted) // 2] if where == "middle" else counted[-1]
    victim.printed_balance = victim.balance + kes(rng.between(500, 5_000))
    victim.flags.append("tampered_balance")


def _balance_breaks(rows: list[Row]) -> list[int]:
    """The `seq` of every counted row whose printed balance is not previous balance +/- its amount.

    `rows` are in true (oldest-first) order. The first counted row is the starting point, so it
    cannot break. Failed rows sit outside the chain.
    """
    breaks: list[int] = []
    previous: int | None = None
    for row in rows:
        if not row.counts:
            continue
        if previous is not None and row.printed_balance != previous + row.paid_in - row.withdrawn:
            breaks.append(row.seq)
        previous = row.printed_balance
    return breaks


def _summary(rows: list[Row]) -> list[dict[str, Any]]:
    """Totals by transaction type over Completed rows, as in the page-1 SUMMARY table."""
    labels = {**{key: kind.label for key, kind in KINDS.items()}, "charge": CHARGES_LABEL}
    totals: dict[str, list[int]] = {}
    for row in rows:
        if row.counts:
            total = totals.setdefault(row.kind, [0, 0])
            total[0] += row.paid_in
            total[1] += row.withdrawn
    return [
        {
            "type": key,
            "label": labels[key],
            "paid_in_cents": totals[key][0],
            "withdrawn_cents": totals[key][1],
        }
        for key in labels
        if key in totals
    ]


def build_mpesa(seed: int, number: int) -> tuple[Pdf, dict[str, Any]]:
    """Build statement `number` (0-based). Returns the PDF and its ground truth."""
    rng = Rng(seed, "mpesa", number)
    newest_first = number % 2 == 1
    style = Style(negative_withdrawn=(number // 2) % 2 == 1, zero_cells=(number // 4) % 2 == 1)
    start = datetime(2025, 1, 6, 8, 0, 0) + timedelta(
        days=rng.between(0, 600), minutes=rng.between(0, 600)
    )
    opening = kes(rng.between(3_000, 250_000), rng.choice((0, 0, 50)))

    rows = _build_rows(rng, number, opening, start)
    for row in rows:
        row.printed_balance = row.balance
    if number in TAMPERED:
        _tamper(rng, rows, TAMPERED[number])
    breaks = _balance_breaks(rows)

    summary = _summary(rows)
    total_in = sum(item["paid_in_cents"] for item in summary)
    total_out = sum(item["withdrawn_cents"] for item in summary)

    printed = list(reversed(rows)) if newest_first else rows
    row_no_of = {row.seq: position for position, row in enumerate(printed, start=1)}

    table_rows: list[list[str]] = [list(HEADER)]
    truth_rows: list[dict[str, Any]] = []
    for row in printed:
        lines = wrap_text(row.details, WIDTHS[DETAILS_COLUMN])
        cells = [
            row.receipt,
            local_text(row.moment),
            "\n".join(lines),
            row.status,
            style.paid_in(row.paid_in),
            style.withdrawn(row.withdrawn),
            format_cents(row.printed_balance),
        ]
        for column, cell in enumerate(cells):
            if column != DETAILS_COLUMN:
                check_fits(cell, WIDTHS[column])
        table_rows.append(cells)
        truth_rows.append(
            {
                "row_no": row_no_of[row.seq],
                "seq": row.seq,
                "receipt_no": row.receipt,
                "completed_at_local": local_text(row.moment),
                "completed_at_utc": utc_text(row.moment),
                "details": row.details,
                "details_lines": lines,
                "status": row.status,
                "kind": row.kind,
                "paid_in_cents": row.paid_in,
                "withdrawn_cents": row.withdrawn,
                "printed_balance_cents": row.printed_balance,
                "true_balance_cents": row.balance,
                "counts_toward_balance": row.counts,
                "flags": row.flags,
                "charge_for_row_no": row_no_of[row.charge_for_seq] if row.charge_for_seq else None,
            }
        )

    summary_rows = [list(SUMMARY_HEADER)]
    for item in summary:
        summary_rows.append(
            [
                item["label"],
                style.paid_in(item["paid_in_cents"]),
                style.withdrawn(item["withdrawn_cents"]),
            ]
        )
    summary_rows.append(["TOTAL", style.paid_in(total_in), style.withdrawn(total_out)])

    customer = names.person(rng)
    phone = names.masked_phone(rng)
    first_day: date = rows[0].moment.date()
    last_day: date = rows[-1].moment.date()
    request_day = last_day + timedelta(days=rng.between(1, 5))
    password = names.password(rng)
    wrong_password = names.password(rng)
    owner_password = names.password(rng)

    story: list[Any] = [
        Paragraph("MOBILE MONEY STATEMENT", TITLE_STYLE),
        Paragraph(f"Customer Name: {customer}", BODY_STYLE),
        Paragraph(f"Mobile Number: {phone}", BODY_STYLE),
        Paragraph(
            f"Statement Period: {long_day_text(first_day)} - {long_day_text(last_day)}", BODY_STYLE
        ),
        Paragraph(f"Request Date: {long_day_text(request_day)}", BODY_STYLE),
        Spacer(1, 6),
        Paragraph("SUMMARY", HEADING_STYLE),
        make_table(summary_rows, SUMMARY_WIDTHS, right_aligned=(1, 2), repeat=0),
        Spacer(1, 8),
        Paragraph("DETAILED STATEMENT", HEADING_STYLE),
        make_table(table_rows, WIDTHS, right_aligned=RIGHT_ALIGNED),
    ]
    pdf = build_pdf(
        story,
        title=f"Synthetic statement mpesa-{number + 1:03d}",
        user_password=password,
        owner_password=owner_password,
    )

    cases = [
        "newest_first" if newest_first else "oldest_first",
        "withdrawn_negative" if style.negative_withdrawn else "withdrawn_plain",
        "zero_cells" if style.zero_cells else "blank_cells",
        "encrypted",
    ]
    if pdf.pages > 1:
        cases.append("multi_page")
    if any(len(row["details_lines"]) > 1 for row in truth_rows):
        cases.append("wrapped_details")
    if any(not row["counts_toward_balance"] for row in truth_rows):
        cases.append("not_completed_row")
    if any(row["charge_for_row_no"] for row in truth_rows):
        cases.append("charge_rows_share_receipt")
    if number in TAMPERED:
        cases.append("tampered_balance")

    truth: dict[str, Any] = {
        "schema_version": 1,
        "kind": "mpesa",
        "id": f"mpesa-{number + 1:03d}",
        "seed": seed,
        "synthetic": True,
        "currency": "KES",
        "encrypted": True,
        "password": password,
        "wrong_password": wrong_password,
        "print_order": "newest_first" if newest_first else "oldest_first",
        "withdrawn_style": "negative" if style.negative_withdrawn else "plain",
        "empty_cell_style": "zero" if style.zero_cells else "blank",
        "columns": HEADER,
        "page_count": pdf.pages,
        "customer_name": customer,
        "mobile_number_masked": phone,
        "period_start": first_day.isoformat(),
        "period_end": last_day.isoformat(),
        "request_date": request_day.isoformat(),
        "opening_balance_cents": opening,
        "closing_balance_cents": next(row.balance for row in reversed(rows) if row.counts),
        "reconciles": not breaks,
        "balance_break_row_nos": sorted(row_no_of[seq] for seq in breaks),
        "summary": summary,
        "summary_total_paid_in_cents": total_in,
        "summary_total_withdrawn_cents": total_out,
        "cases": cases,
        "rows": truth_rows,
    }
    return pdf, truth
