"""Shared reportlab helpers: the SYNTHETIC banner on every page, tables, wrapping, encryption."""

from collections.abc import Sequence
from dataclasses import dataclass
from io import BytesIO
from typing import Any

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.pdfencrypt import StandardEncryption
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase.pdfmetrics import stringWidth
from reportlab.pdfgen import canvas
from reportlab.platypus import SimpleDocTemplate, Table, TableStyle

BANNER = "SYNTHETIC - NOT A REAL STATEMENT"
FOOTNOTE = (
    "Synthetic test data made by eval/generators. Not issued by any bank or mobile-money firm."
)

FONT = "Helvetica"
FONT_BOLD = "Helvetica-Bold"
FONT_SIZE = 7
CELL_PAD = 3  # left and right padding inside a table cell, in points
LINE_HEIGHT = 9

PAGE_WIDTH, PAGE_HEIGHT = A4
SIDE_MARGIN = 28
TABLE_WIDTH = PAGE_WIDTH - 2 * SIDE_MARGIN  # 539.27 points

TITLE_STYLE = ParagraphStyle("title", fontName=FONT_BOLD, fontSize=11, leading=14, spaceAfter=4)
HEADING_STYLE = ParagraphStyle("heading", fontName=FONT_BOLD, fontSize=8, leading=11, spaceBefore=6)
BODY_STYLE = ParagraphStyle("body", fontName=FONT, fontSize=8, leading=11)


def text_width(text: str, *, bold: bool = False) -> float:
    return stringWidth(text, FONT_BOLD if bold else FONT, FONT_SIZE)


def wrap_text(text: str, column_width: float) -> list[str]:
    """Break text into lines that fit a column, splitting between words only.

    The generator does the wrapping itself, so the ground truth knows the exact printed lines.
    """
    room = column_width - 2 * CELL_PAD - 2  # a little slack so text never touches the border
    lines: list[str] = []
    current = ""
    for word in text.split():
        candidate = f"{current} {word}".strip()
        if text_width(candidate) <= room or not current:
            current = candidate
        else:
            lines.append(current)
            current = word
    lines.append(current)
    too_wide = [line for line in lines if text_width(line) > room]
    if too_wide:
        raise ValueError(f"A word is too wide for its column: {too_wide[0]!r}")
    return lines


def check_fits(text: str, column_width: float, *, bold: bool = False) -> str:
    """Return text unchanged, or fail loudly if it would spill out of its column."""
    if text_width(text, bold=bold) > column_width - 2 * CELL_PAD:
        raise ValueError(f"{text!r} does not fit a {column_width:.0f} point column")
    return text


class _NumberedCanvas(canvas.Canvas):
    """Draws the banner and 'Page x of y' on every page once the page count is known."""

    def __init__(self, *args: Any, **kwargs: Any) -> None:
        super().__init__(*args, **kwargs)
        self._saved_pages: list[dict[str, Any]] = []

    def showPage(self) -> None:  # noqa: N802 (reportlab's own name)
        self._saved_pages.append(dict(self.__dict__))
        self._startPage()

    def save(self) -> None:
        total = len(self._saved_pages)
        for number, state in enumerate(self._saved_pages, start=1):
            self.__dict__.update(state)
            self._draw_chrome(number, total)
            super().showPage()
        super().save()

    def _draw_chrome(self, number: int, total: int) -> None:
        self.setFillColor(colors.black)
        self.setFont(FONT_BOLD, 9)
        self.drawCentredString(PAGE_WIDTH / 2, PAGE_HEIGHT - 24, BANNER)
        self.setFont(FONT, 6)
        self.drawString(SIDE_MARGIN, 18, FOOTNOTE)
        self.drawRightString(PAGE_WIDTH - SIDE_MARGIN, 18, f"Page {number} of {total}")


NumberedCanvas = _NumberedCanvas  # for layouts that draw their own page chrome (see mpesa_ruled)


def table_style(*, right_aligned: Sequence[int], header_rows: int = 1) -> TableStyle:
    """Flat, light-grey table: grey header, thin lines, numbers on the right."""
    commands: list[tuple[Any, ...]] = [
        ("FONTNAME", (0, 0), (-1, -1), FONT),
        ("FONTSIZE", (0, 0), (-1, -1), FONT_SIZE),
        ("LEADING", (0, 0), (-1, -1), LINE_HEIGHT),
        ("FONTNAME", (0, 0), (-1, header_rows - 1), FONT_BOLD),
        ("BACKGROUND", (0, 0), (-1, header_rows - 1), colors.Color(0.92, 0.92, 0.92)),
        ("GRID", (0, 0), (-1, -1), 0.25, colors.Color(0.6, 0.6, 0.6)),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), CELL_PAD),
        ("RIGHTPADDING", (0, 0), (-1, -1), CELL_PAD),
        ("TOPPADDING", (0, 0), (-1, -1), 2),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 2),
    ]
    for column in right_aligned:
        commands.append(("ALIGN", (column, 0), (column, -1), "RIGHT"))
    return TableStyle(commands)


def make_table(
    rows: list[list[str]], widths: Sequence[float], *, right_aligned: Sequence[int], repeat: int = 1
) -> Table:
    table = Table(rows, colWidths=list(widths), repeatRows=repeat)
    table.setStyle(table_style(right_aligned=right_aligned, header_rows=repeat or 1))
    return table


@dataclass(frozen=True)
class Pdf:
    data: bytes
    pages: int


def build_pdf(
    story: list[Any],
    *,
    title: str,
    user_password: str | None,
    owner_password: str,
    canvasmaker: type[canvas.Canvas] = _NumberedCanvas,
    side_margin: float = SIDE_MARGIN,
) -> Pdf:
    """Lay out the story.

    `invariant` mode fixes dates and ids, so the same input gives the same bytes. The last two
    arguments are for a layout with its own page chrome and margins. The defaults are the layout
    the first 50 statements use, and they must never change what those produce.
    """
    buffer = BytesIO()
    encrypt = None
    if user_password is not None:
        # 128-bit RC4 is deterministic. AES-256 adds random salts, which would break
        # "same seed, same bytes".
        encrypt = StandardEncryption(
            user_password, ownerPassword=owner_password, canModify=0, canAnnotate=0, strength=128
        )
    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=side_margin,
        rightMargin=side_margin,
        topMargin=44,
        bottomMargin=34,
        title=title,
        author="eval/generators (synthetic)",
        invariant=1,
        encrypt=encrypt,
    )
    doc.build(story, canvasmaker=canvasmaker)
    return Pdf(data=buffer.getvalue(), pages=doc.page)
