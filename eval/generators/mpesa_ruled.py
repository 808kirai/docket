"""Synthetic M-Pesa-style statements in a second layout: a ruled grid, a centred header band.

The first 40 statements (generators/mpesa.py) have a plain grey table. This layout follows what
was measured on one real statement (about 2019 style, within +/-0.3%), and nothing else about
that statement is copied: every name, number and amount here is invented.

  - Portrait A4. Column left edges as a share of the page width: Receipt No. 6.0, Completion Time
    14.9, Details 32.4, Transaction Status 58.8, Paid In 67.6, Withdrawn 76.3, Balance 85.1. The
    right edge is 94.0.
  - A full grid: a line under every row and between every column.
  - The header is a filled band with white bold text, centred over its column, about 1.6 row
    heights tall. Only "Transaction / Status" wraps.
  - Receipt, time, Details and status are left-aligned. Paid In, Withdrawn and Balance are
    right-aligned. Details wraps over two lines or more.
  - Time is YYYY-MM-DD HH:MM:SS on one line. Amounts have commas and 2 decimals, no currency.
    Withdrawn has a minus. An unused cell is blank. A balance can be negative.
  - Above the table: the page number (top right), a title, the customer block, SUMMARY (TRANSACTION
    TYPE, PAID IN, PAID OUT, and a bold TOTAL line with no colon) and DETAILED STATEMENT. Below it:
    a disclaimer and, on every page, a footer band.
  - Overdraft-style groups: rows that share a receipt number and a time, printed in an order that
    is NOT the order the balances follow. Each row's printed balance is the true running balance
    at its own place in the posting order (`seq`), so the statement is honest, but a check that
    compares each row only with the row printed above it sees a break.

Nothing here carries a Safaricom or M-Pesa logo, name or colour, and every page says it is
synthetic. Layouts the real statement did not show (later pages, failed rows, newer layouts) are
varied on purpose, not guessed:
  - printed order: oldest first or newest first
  - the header on later pages: repeated, or not
  - a Failed row that must not count toward the balance
  - a tampered balance
  - 0 to 3 overdraft groups, and statements of about 12, 30 and 70 rows

Every choice comes from the statement number, so each case is guaranteed to appear.
"""

from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any

from reportlab.lib import colors
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import Paragraph, Spacer, Table, TableStyle

from generators import names
from generators.amounts import format_cents, kes
from generators.clock import local_text, long_day_text, utc_text
from generators.mpesa import (
    CHARGES_LABEL,
    HEADER,
    IN_KINDS,
    KINDS,
    OUT_KINDS,
    Row,
    _balance_breaks,
    _charge_cents,
    _details_text,
    _tamper,
)
from generators.pdfkit import (
    BANNER,
    BODY_STYLE,
    CELL_PAD,
    FONT,
    FONT_BOLD,
    FONT_SIZE,
    FOOTNOTE,
    HEADING_STYLE,
    LINE_HEIGHT,
    PAGE_HEIGHT,
    PAGE_WIDTH,
    TITLE_STYLE,
    NumberedCanvas,
    Pdf,
    build_pdf,
    check_fits,
    text_width,
    wrap_text,
)
from generators.rng import Rng

COUNT = 12  # statements in this layout: ids mpesa-ruled-001 to mpesa-ruled-012

COLUMN_LEFT_PCT = (6.0, 14.9, 32.4, 58.8, 67.6, 76.3, 85.1)
RIGHT_EDGE_PCT = 94.0
_EDGES = [pct * PAGE_WIDTH / 100 for pct in (*COLUMN_LEFT_PCT, RIGHT_EDGE_PCT)]
WIDTHS = [right - left for left, right in zip(_EDGES, _EDGES[1:], strict=False)]
SIDE_MARGIN = _EDGES[0]
DETAILS_COLUMN = 2
RIGHT_ALIGNED = (4, 5, 6)
ALIGNMENT = ["left", "left", "left", "left", "right", "right", "right"]

PADDING = 2  # top and bottom padding of a data cell
ROW_HEIGHT = LINE_HEIGHT + 2 * PADDING  # a one-line data row: 13 points
HEADER_ROW_HEIGHTS = 1.6
HEADER_HEIGHT = HEADER_ROW_HEIGHTS * ROW_HEIGHT  # 20.8 points, room for two header lines
HEADER_PADDING = (HEADER_HEIGHT - 2 * LINE_HEIGHT) / 2

BAND = colors.Color(0.17, 0.24, 0.31)  # a dark slate band: no brand colour
GRID = colors.Color(0.15, 0.15, 0.15)

SUMMARY_HEADER = ["TRANSACTION TYPE", "PAID IN", "PAID OUT"]
SUMMARY_WIDTHS = [230, 85, 85]
DISCLAIMER = (
    "Disclaimer: this is a made-up statement for testing software. It is not a record of any "
    "account and it was not issued by any bank or mobile-money firm."
)
DISCLAIMER_STYLE = ParagraphStyle(
    "disclaimer", fontName=FONT, fontSize=6.5, leading=9, spaceBefore=6
)

EVENTS = (10, 26, 60)  # transactions per statement, picked by statement number
GROUPS = (0, 1, 2, 3)  # overdraft groups per statement, picked by statement number
TAMPERED = {4: "middle", 11: "last"}  # statement number -> which counted row gets a wrong balance
EXTRA_LABELS = {
    "overdraft_advance": "Overdraft Advance",
    "overdraft_charge": "Overdraft Charge",
    "overdraft_repayment": "Overdraft Repayment",
}


@dataclass
class RuledRow(Row):
    group: int | None = None  # which overdraft group this row belongs to, if any


class _RuledCanvas(NumberedCanvas):
    """The page chrome of this layout: banner on top, page number top right, a footer band."""

    def _draw_chrome(self, number: int, total: int) -> None:
        self.setFillColor(colors.black)
        self.setFont(FONT_BOLD, 9)
        self.drawCentredString(PAGE_WIDTH / 2, PAGE_HEIGHT - 24, BANNER)
        self.setFont(FONT, 8)
        self.drawRightString(
            PAGE_WIDTH - SIDE_MARGIN, PAGE_HEIGHT - 24, f"Page {number} of {total}"
        )
        self.setFillColor(BAND)
        self.rect(SIDE_MARGIN, 10, PAGE_WIDTH - 2 * SIDE_MARGIN, 14, stroke=0, fill=1)
        self.setFillColor(colors.white)
        self.setFont(FONT, 6)
        self.drawString(SIDE_MARGIN + 6, 15.5, FOOTNOTE)


def _table_style(*, tall_header: bool, bold_last_row: bool = False) -> TableStyle:
    """A full grid, a filled header band with white bold centred text, numbers on the right."""
    commands: list[tuple[Any, ...]] = [
        ("FONTNAME", (0, 0), (-1, -1), FONT),
        ("FONTSIZE", (0, 0), (-1, -1), FONT_SIZE),
        ("LEADING", (0, 0), (-1, -1), LINE_HEIGHT),
        ("GRID", (0, 0), (-1, -1), 0.5, GRID),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), CELL_PAD),
        ("RIGHTPADDING", (0, 0), (-1, -1), CELL_PAD),
        ("TOPPADDING", (0, 1), (-1, -1), PADDING),
        ("BOTTOMPADDING", (0, 1), (-1, -1), PADDING),
        ("FONTNAME", (0, 0), (-1, 0), FONT_BOLD),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("BACKGROUND", (0, 0), (-1, 0), BAND),
        ("ALIGN", (0, 0), (-1, 0), "CENTER"),
        ("VALIGN", (0, 0), (-1, 0), "MIDDLE"),
        ("TOPPADDING", (0, 0), (-1, 0), HEADER_PADDING if tall_header else PADDING),
        ("BOTTOMPADDING", (0, 0), (-1, 0), HEADER_PADDING if tall_header else PADDING),
    ]
    if bold_last_row:
        commands.append(("FONTNAME", (0, -1), (-1, -1), FONT_BOLD))
    return TableStyle(commands)


def _right_align(style: TableStyle, columns: tuple[int, ...]) -> None:
    for column in columns:
        style.add("ALIGN", (column, 1), (column, -1), "RIGHT")


def _build_rows(rng: Rng, number: int, opening: int, start: datetime) -> list[RuledRow]:
    """The transactions in true (posting) order, with exact integer balances and overdraft groups.

    A group is rows that share one receipt and one time. Two kinds:
      - payment: an overdraft advance (money in), the payment it covers, and a charge
      - repayment: money received, and part of it taken to repay what is owed
    """
    events_total = EVENTS[number % len(EVENTS)]
    groups_wanted = GROUPS[(number // len(EVENTS)) % len(GROUPS)]
    failed_left = (1 + number % 2) if number % 3 == 1 else 0
    group_events: set[int] = set()
    while len(group_events) < groups_wanted:
        group_events.add(rng.between(2, events_total - 1))

    rows: list[RuledRow] = []
    balance = opening
    owed = 0
    moment = start
    used: set[str] = set()
    receipt_room = WIDTHS[0] - 2 * CELL_PAD - 1
    group_no = 0

    def new_receipt() -> str:
        while True:
            receipt = "ZZ" + rng.text("ABCDEFGHJKLMNPQRSTUVWXYZ0123456789", 8)  # "ZZ": synthetic
            if receipt not in used and text_width(receipt) <= receipt_room:
                used.add(receipt)
                return receipt

    def add(**values: Any) -> RuledRow:
        row = RuledRow(seq=len(rows) + 1, **values)
        rows.append(row)
        return row

    event = 0
    while event < events_total or failed_left > 0:
        moment += timedelta(minutes=rng.between(20, 1500), seconds=rng.between(0, 59))
        receipt = new_receipt()
        if event in group_events:
            group_no += 1
            shared = {"receipt": receipt, "moment": moment, "group": group_no}
            if owed > 0 and rng.chance(0.5):  # repayment: money in, then some of it taken back
                received = kes(rng.between(100, 30_000))
                repaid = min(owed, received)
                balance += received
                add(
                    **shared, details=_details_text(rng, "received"), status="Completed",
                    kind="received", paid_in=received, withdrawn=0, balance=balance,
                    flags=["overdraft_group"],
                )  # fmt: skip
                balance -= repaid
                add(
                    **shared, details="Overdraft Repayment", status="Completed",
                    kind="overdraft_repayment", paid_in=0, withdrawn=repaid, balance=balance,
                    flags=["overdraft_group"],
                )  # fmt: skip
                owed -= repaid
            else:  # payment: an advance, the payment it covers, and a charge
                key = rng.choice(("paybill", "buy_goods"))
                shortfall = kes(rng.between(200, 5_000), rng.choice((0, 0, 50)))
                payment = max(balance, 0) + shortfall
                charge = kes(rng.between(5, 80))
                advance = shortfall + charge
                if rng.chance(0.5):  # the advance falls short, so the balance goes below zero
                    advance = max(kes(50), advance - kes(rng.between(50, 400)))
                balance += advance
                add(
                    **shared, details="Overdraft Advance", status="Completed",
                    kind="overdraft_advance", paid_in=advance, withdrawn=0, balance=balance,
                    flags=["overdraft_group"],
                )  # fmt: skip
                balance -= payment
                add(
                    **shared, details=_details_text(rng, key), status="Completed",
                    kind=key, paid_in=0, withdrawn=payment, balance=balance,
                    flags=["overdraft_group"],
                )  # fmt: skip
                balance -= charge
                add(
                    **shared, details="Overdraft Charge", status="Completed",
                    kind="overdraft_charge", paid_in=0, withdrawn=charge, balance=balance,
                    flags=["overdraft_group"],
                )  # fmt: skip
                owed += advance
            event += 1
            continue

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
        details = _details_text(rng, key)
        if failed_left > 0 and not kind.money_in and rng.chance(0.15):
            failed_left -= 1  # listed, but the balance does not move
            add(
                receipt=receipt, moment=moment, details=details, status="Failed", kind=key,
                paid_in=0, withdrawn=amount, balance=balance, flags=["not_completed"],
            )  # fmt: skip
        elif kind.money_in:
            balance += amount
            add(
                receipt=receipt, moment=moment, details=details, status="Completed", kind=key,
                paid_in=amount, withdrawn=0, balance=balance,
            )  # fmt: skip
        else:
            balance -= amount
            main = add(
                receipt=receipt, moment=moment, details=details, status="Completed", kind=key,
                paid_in=0, withdrawn=amount, balance=balance,
            )  # fmt: skip
            if kind.charge_label:
                balance -= charge
                add(
                    receipt=receipt, moment=moment, details=kind.charge_label,
                    status="Completed", kind="charge", paid_in=0, withdrawn=charge,
                    balance=balance, flags=["charge_row"], charge_for_seq=main.seq,
                )  # fmt: skip
        event += 1
    return rows


def _printed_oldest_first(rows: list[RuledRow]) -> list[RuledRow]:
    """The rows in the order an oldest-first statement prints them.

    Rows outside a group keep their posting order. Inside a group the order is NOT the order the
    balances follow: the first two rows swap places (the payment before its advance, the
    repayment before the money received). Reversed for a newest-first print, the group is still
    out of balance order.
    """
    printed: list[RuledRow] = []
    position = 0
    while position < len(rows):
        group = rows[position].group
        end = position + 1
        while group is not None and end < len(rows) and rows[end].group == group:
            end += 1
        block = rows[position:end]
        if len(block) > 1:
            block[0], block[1] = block[1], block[0]
        printed.extend(block)
        position = end
    return printed


def _strict_breaks(printed: list[RuledRow], *, newest_first: bool) -> list[int]:
    """`seq` of every row whose printed balance does not follow from the Completed row printed just
    before it, as a check that compares only neighbours in print order would see it."""
    counted = [row for row in printed if row.counts]
    breaks: list[int] = []
    for before, after in zip(counted, counted[1:], strict=False):
        if newest_first:  # `before` is the newer row: its balance = the older row's + its amount
            ok = before.printed_balance == after.printed_balance + before.paid_in - before.withdrawn
        else:
            ok = after.printed_balance == before.printed_balance + after.paid_in - after.withdrawn
        if not ok:
            breaks.append(after.seq)
    return breaks


def _summary(rows: list[RuledRow]) -> list[dict[str, Any]]:
    labels = {
        **{key: kind.label for key, kind in KINDS.items()},
        "charge": CHARGES_LABEL,
        **EXTRA_LABELS,
    }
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


def _paid_in(cents: int) -> str:
    return format_cents(cents) if cents else ""


def _withdrawn(cents: int) -> str:
    return format_cents(-cents) if cents else ""


def build_mpesa_ruled(seed: int, number: int) -> tuple[Pdf, dict[str, Any]]:
    """Build ruled statement `number` (0-based). Returns the PDF and its ground truth."""
    rng = Rng(seed, "mpesa-ruled", number)
    newest_first = number % 2 == 1
    repeat_header = (number // 2) % 2 == 0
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

    printed_oldest = _printed_oldest_first(rows)
    printed = printed_oldest[::-1] if newest_first else printed_oldest
    row_no_of = {row.seq: position for position, row in enumerate(printed, start=1)}
    strict_breaks = _strict_breaks(printed, newest_first=newest_first)

    table_rows: list[list[str]] = [list(HEADER)]
    truth_rows: list[dict[str, Any]] = []
    for row in printed:
        lines = wrap_text(row.details, WIDTHS[DETAILS_COLUMN])
        cells = [
            row.receipt,
            local_text(row.moment),
            "\n".join(lines),
            row.status,
            _paid_in(row.paid_in),
            _withdrawn(row.withdrawn),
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
                "group_id": row.group,
            }
        )

    summary_rows = [list(SUMMARY_HEADER)]
    for item in summary:
        summary_rows.append(
            [item["label"], _paid_in(item["paid_in_cents"]), _withdrawn(item["withdrawn_cents"])]
        )
    summary_rows.append(["TOTAL", _paid_in(total_in), _withdrawn(total_out)])

    groups = []
    for group in sorted({row.group for row in rows if row.group is not None}):
        members = [row for row in rows if row.group == group]
        in_print_order = sorted(members, key=lambda r: row_no_of[r.seq])
        groups.append(
            {
                "group_id": group,
                "kind": "overdraft_payment" if len(members) == 3 else "overdraft_repayment",
                "receipt_no": members[0].receipt,
                "completed_at_local": local_text(members[0].moment),
                "row_nos_in_print_order": [row_no_of[row.seq] for row in in_print_order],
                "seqs_in_print_order": [row.seq for row in in_print_order],
                "seqs_in_posting_order": [row.seq for row in members],
                "printed_in_balance_order": False,
            }
        )

    customer = names.person(rng)
    phone = names.masked_phone(rng)
    first_day: date = rows[0].moment.date()
    last_day: date = rows[-1].moment.date()
    request_day = last_day + timedelta(days=rng.between(1, 5))
    password = names.password(rng)
    wrong_password = names.password(rng)
    owner_password = names.password(rng)

    summary_table = Table(summary_rows, colWidths=SUMMARY_WIDTHS, hAlign="LEFT")
    summary_style = _table_style(tall_header=False, bold_last_row=True)
    _right_align(summary_style, (1, 2))
    summary_table.setStyle(summary_style)

    detail_table = Table(
        table_rows,
        colWidths=WIDTHS,
        rowHeights=[HEADER_HEIGHT] + [None] * (len(table_rows) - 1),
        repeatRows=1 if repeat_header else 0,
    )
    detail_style = _table_style(tall_header=True)
    _right_align(detail_style, RIGHT_ALIGNED)
    detail_table.setStyle(detail_style)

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
        summary_table,
        Spacer(1, 8),
        Paragraph("DETAILED STATEMENT", HEADING_STYLE),
        detail_table,
        Spacer(1, 6),
        Paragraph(DISCLAIMER, DISCLAIMER_STYLE),
    ]
    pdf = build_pdf(
        story,
        title=f"Synthetic statement mpesa-ruled-{number + 1:03d}",
        user_password=password,
        owner_password=owner_password,
        canvasmaker=_RuledCanvas,
        side_margin=SIDE_MARGIN,
    )

    cases = [
        "newest_first" if newest_first else "oldest_first",
        "ruled_grid",
        "centred_header",
        "right_aligned_amounts",
        "withdrawn_negative",
        "blank_cells",
        "encrypted",
    ]
    if pdf.pages > 1:
        cases.append("multi_page")
        cases.append("header_repeated" if repeat_header else "header_not_repeated")
    if any(len(row["details_lines"]) > 1 for row in truth_rows):
        cases.append("wrapped_details")
    if any(not row["counts_toward_balance"] for row in truth_rows):
        cases.append("not_completed_row")
    if any(row["charge_for_row_no"] for row in truth_rows):
        cases.append("charge_rows_share_receipt")
    if groups:
        cases.extend(["overdraft_group", "group_not_in_balance_order"])
    if any(row["printed_balance_cents"] < 0 for row in truth_rows):
        cases.append("negative_balance")
    if number in TAMPERED:
        cases.append("tampered_balance")

    truth: dict[str, Any] = {
        "schema_version": 1,
        "kind": "mpesa",
        "layout": "ruled",
        "id": f"mpesa-ruled-{number + 1:03d}",
        "seed": seed,
        "synthetic": True,
        "currency": "KES",
        "encrypted": True,
        "password": password,
        "wrong_password": wrong_password,
        "print_order": "newest_first" if newest_first else "oldest_first",
        "withdrawn_style": "negative",
        "empty_cell_style": "blank",
        "header_repeated_on_later_pages": repeat_header,
        "geometry": {
            "page_width_pt": PAGE_WIDTH,
            "column_left_edges_pct": list(COLUMN_LEFT_PCT),
            "right_edge_pct": RIGHT_EDGE_PCT,
            "column_alignment": ALIGNMENT,
            "header": "filled band, white bold text, centred, about 1.6 row heights",
            "header_row_heights": HEADER_ROW_HEIGHTS,
            "grid": "full",
            "page_number": "top right",
            "footer_band": True,
        },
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
        "strict_break_row_nos": sorted(row_no_of[seq] for seq in strict_breaks),
        "groups": groups,
        "summary": summary,
        "summary_total_paid_in_cents": total_in,
        "summary_total_withdrawn_cents": total_out,
        "cases": cases,
        "rows": truth_rows,
    }
    return pdf, truth
