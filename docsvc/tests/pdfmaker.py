"""Test helper: draw a statement PDF the way a printed table looks, with options for the ways a
layout can drift. Tests only. The expected rows in tests are typed by hand, never read back from
here, so this file can't make a wrong parser look right."""

from __future__ import annotations

import io
from collections.abc import Sequence

import pikepdf
from reportlab.pdfbase.pdfmetrics import stringWidth
from reportlab.pdfgen import canvas

HEADERS = {
    "receipt": "Receipt No.",
    "time": "Completion Time",
    "details": "Details",
    "status": "Transaction Status",
    "paid_in": "Paid In",
    "withdrawn": "Withdrawn",
    "balance": "Balance",
}
WIDTHS = {
    "receipt": 66,
    "time": 90,
    "details": 140,
    "status": 80,
    "paid_in": 52,
    "withdrawn": 56,
    "balance": 58,
}
DEFAULT_ORDER = ("receipt", "time", "details", "status", "paid_in", "withdrawn", "balance")
NUMBER_COLUMNS = ("paid_in", "withdrawn", "balance")

FONT = "Helvetica"
SIZE = 7.5
LEADING = 9.5
ROW_GAP = 4.0
LEFT = 20.0
PAGE_W, PAGE_H = 595.0, 842.0
TOP_PAGE_1 = 700.0
TOP_NEXT = 800.0
BOTTOM = 70.0


def _wrap(text: str, width: float) -> list[str]:
    lines: list[str] = []
    current = ""
    for word in text.split():
        trial = f"{current} {word}".strip()
        if current and stringWidth(trial, FONT, SIZE) > width - 6:
            lines.append(current)
            current = word
        else:
            current = trial
    return [*lines, current] if current else lines or [""]


def build_statement_pdf(
    rows: Sequence[dict[str, str]],
    *,
    column_order: Sequence[str] = DEFAULT_ORDER,
    numbers: str = "left",
    repeat_header: bool = True,
    wrap_time: bool = False,
    wrap_headers: str | None = None,  # None, or "top" / "bottom": where one-word headers sit
    footer: bool = True,
    summary: tuple[str, str] | None = None,
    summary_in_first: bool = True,
    rows_per_page: int | None = None,
    extra_line_under_row: tuple[int, dict[str, str]] | None = None,
    header_align: str = "left",  # "left", or "centre": headers centred over their columns
    rules: str | None = None,  # None, or the ruled grid as "lines", "rects" or "cells"
    widths: dict[str, float] | None = None,  # column widths, instead of WIDTHS
    left: float = LEFT,
    total_label: str = "TOTAL:",
    page_number_top: bool = False,
    disclaimer: bool = False,
) -> bytes:
    """`rows` hold the text exactly as printed: receipt, time, details, status, paid_in,
    withdrawn, balance. A column missing from `column_order` is simply not printed."""
    wide = {**WIDTHS, **(widths or {})}
    x_of: dict[str, float] = {}
    x = left
    for name in column_order:
        x_of[name] = x
        x += wide[name]
    right = x
    table_top = 0.0
    last_bottom = 0.0

    buffer = io.BytesIO()
    pdf = canvas.Canvas(buffer, pagesize=(PAGE_W, PAGE_H))
    pdf.setFont(FONT, SIZE)
    page_no = 0

    def text(at_x: float, at_y: float, value: str) -> None:
        pdf.drawString(at_x, at_y, value)

    def head(name: str, at_y: float, label: str) -> None:
        if header_align == "centre":
            pdf.drawCentredString(x_of[name] + wide[name] / 2, at_y, label)
        else:
            text(x_of[name] + 3, at_y, label)

    def header(y: float) -> float:
        nonlocal table_top
        table_top = y + SIZE + 2
        for name in column_order:
            label = HEADERS[name]
            if wrap_headers is None:
                head(name, y, label)
                continue
            first, _, second = label.partition(" ")  # "Transaction" over "Status"
            if second:
                head(name, y, first)
                head(name, y - LEADING, second)
            else:  # a one-word header sits on the top line or the bottom line
                head(name, y if wrap_headers == "top" else y - LEADING, first)
        lines = 1 if wrap_headers is None else 2
        return y - lines * LEADING - ROW_GAP

    def cell(name: str, x0: float, y: float, value: str) -> None:
        if name in NUMBER_COLUMNS and numbers == "right":
            pdf.drawRightString(x0 + wide[name] - 3, y, value)
        else:
            text(x0 + 3, y, value)

    def new_page(first: bool) -> float:
        nonlocal page_no
        page_no += 1
        pdf.setFont(FONT, SIZE)
        if page_number_top:
            text(PAGE_W - 70, 825, f"Page {page_no}")
        if first:
            text(LEFT, 800, "MPESA FULL STATEMENT")
            text(LEFT, 790, "Customer Name: ASHA WAMBUI KAMAU")
            text(LEFT, 780, "Mobile Number: 2547XXXXX001")
            if summary is not None:
                text(LEFT, 760, "SUMMARY")
                labels = ("PAID IN", "PAID OUT") if summary_in_first else ("PAID OUT", "PAID IN")
                text(LEFT, 748, "TRANSACTION TYPE")
                text(300, 748, labels[0])
                text(400, 748, labels[1])
                text(LEFT, 736, "Send Money")
                text(300, 736, "0.00")
                text(400, 736, "1.00")
                text(LEFT, 724, total_label)
                text(300, 724, summary[0])
                text(400, 724, summary[1])
            text(LEFT, 712, "DETAILED STATEMENT")
        y = TOP_PAGE_1 if first else TOP_NEXT
        if first or repeat_header:
            y = header(y)
        return y

    def grid(top: float, bottom: float) -> None:
        """The ruled lines of the table on this page: a line between every pair of columns and
        under every row. Drawn as lines, as thin filled rectangles, or (cells) with the rows."""
        if rules not in ("lines", "rects") or bottom >= top:
            return
        for x_line in [*x_of.values(), right]:
            if rules == "lines":
                pdf.line(x_line, top, x_line, bottom)
            else:
                pdf.rect(x_line - 0.25, bottom, 0.5, top - bottom, stroke=0, fill=1)

    y = new_page(first=True)
    on_page = 0
    for index, row in enumerate(rows):
        details = _wrap(row.get("details", ""), wide["details"]) if "details" in x_of else [""]
        time_lines = row.get("time", "").split(" ", 1) if wrap_time else [row.get("time", "")]
        extra = {}
        if extra_line_under_row is not None and extra_line_under_row[0] == index:
            extra = extra_line_under_row[1]
        height = max(len(details), len(time_lines)) + (1 if extra else 0)
        too_low = y - height * LEADING < BOTTOM
        if too_low or (rows_per_page is not None and on_page >= rows_per_page):
            grid(table_top, last_bottom)
            if footer:
                text(280, 40, f"Page {page_no}")
            pdf.showPage()
            y = new_page(first=False)
            on_page = 0
        for name in column_order:
            if name == "details":
                for i, line in enumerate(details):
                    text(x_of[name] + 3, y - i * LEADING, line)
            elif name == "time":
                for i, line in enumerate(time_lines):
                    text(x_of[name] + 3, y - i * LEADING, line)
            elif row.get(name):
                cell(name, x_of[name], y, row[name])
        for name, value in extra.items():
            cell(name, x_of[name], y - (height - 1) * LEADING, value)
        last_bottom = y - (height - 1) * LEADING - 2.5
        if rules == "cells":
            for name in column_order:  # every cell has its own border
                pdf.rect(x_of[name], last_bottom, wide[name], y + SIZE + 1.5 - last_bottom)
        y -= height * LEADING + ROW_GAP
        on_page += 1
    grid(table_top, last_bottom)
    if disclaimer:  # a full-width paragraph under the table, as printed statements have
        text(left, y - 16, "Disclaimer: This statement is a record of the transactions on the")
        text(left, y - 25, "account named above and is issued for information only.")
    if footer:
        text(280, 40, f"Page {page_no}")
        text(LEFT, 28, "This statement is for information only.")
    pdf.save()
    return buffer.getvalue()


def blank_pdf(pages: int = 1) -> bytes:
    """A PDF with no text at all: what a scan looks like to a parser that has no OCR."""
    buffer = io.BytesIO()
    pdf = canvas.Canvas(buffer, pagesize=(PAGE_W, PAGE_H))
    for _ in range(pages):
        pdf.rect(50, 50, 200, 200)
        pdf.showPage()
    pdf.save()
    return buffer.getvalue()


def text_pdf(lines: Sequence[str]) -> bytes:
    """A PDF with some text that is not a statement."""
    buffer = io.BytesIO()
    pdf = canvas.Canvas(buffer, pagesize=(PAGE_W, PAGE_H))
    for i, line in enumerate(lines):
        pdf.drawString(50, 780 - i * 14, line)
    pdf.save()
    return buffer.getvalue()


def undecodable_pdf() -> bytes:
    """A PDF that opens and has a page, but whose page content cannot be decoded (bad ASCII85)."""
    out = io.BytesIO()
    with pikepdf.open(io.BytesIO(text_pdf(["Dear Sir,"]))) as pdf:
        pdf.pages[0].Contents.write(
            b"\x1d\x1d this is not ascii85 \x1d~>", filter=pikepdf.Name.ASCII85Decode
        )
        pdf.save(out)
    return out.getvalue()


def encrypt(data: bytes, password: str, *, r: int = 6, owner: str | None = None) -> bytes:
    """Password-protect a PDF. R=6 is AES-256, R=4 is AES-128."""
    out = io.BytesIO()
    with pikepdf.open(io.BytesIO(data)) as pdf:
        locks = pikepdf.Encryption(user=password, owner=owner or password + "-owner", R=r)
        pdf.save(out, encryption=locks)
    return out.getvalue()
