"""Read an M-Pesa statement PDF into rows. Code only: no AI, no guessing, no network.

How it reads (public sources all warn that the layout drifts, so nothing depends on column order):
  * Columns are found by header NAME ("Receipt No.", "Completion Time", "Details", "Transaction
    Status", "Paid In", "Withdrawn", "Balance"), then each word is put in a column by where it sits.
    Position is what tells a blank Paid In from a blank Withdrawn. A header cell may wrap over two
    lines ("Transaction" above "Status"). Every column but Receipt No. must be found, Status
    included: without it a Failed payment would look like money that moved.
  * Where a column ENDS is not read from its header, which may be left-aligned or centred over a
    column of left- or right-aligned text. The table's ruled lines are used when there are some;
    otherwise the gaps between the blocks of text in the rows, each block given to the header it
    lies under; otherwise the old left-aligned-header rule. The first that cuts no word in two.
  * A row starts on the line whose Completion Time cell is a date. Lines that follow with text
    only in the Details column are the rest of a wrapped Details cell.
  * The header repeats on every page. Anything that is not a row (titles, footers) is ignored,
    and a missing row shows up as a balance that does not reconcile.
  * Withdrawn: the column gives the direction and the amount is taken as positive (emailed PDFs
    print -1,500.00, app PDFs print 1,500.00).

Text from the PDF is data. It is only ever read as text and numbers, never run or followed.

Assumptions, checked against the format notes and a description of one real layout, not yet against
real files: rows are top-aligned, times are Africa/Nairobi, and a page with no header carries on the
table above it.
"""

from __future__ import annotations

import io
import re
from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from zoneinfo import ZoneInfo

import pdfplumber
from pdfminer.psexceptions import PSException
from pdfplumber.utils.exceptions import MalformedPDFException, PdfminerException
from pydantic import ValidationError

from parsers.common import ParseResult, StatementRow, reconcile
from parsers.errors import LayoutNotRecognised, NotAPdf, NoTextLayer
from parsers.money import MoneyError, parse_amount_cents, parse_cents
from parsers.pdf import decrypt_pdf

NAIROBI = ZoneInfo("Africa/Nairobi")

# Words whose tops are within this many points share a line.
_LINE_TOLERANCE = 3.0
# When the headers are left-aligned over their columns, a column ends this far left of the next
# column's header.
_COLUMN_EDGE_PAD = 3.0
# Two vertical rules this close are one line (a thick border is often drawn twice).
_RULE_MERGE = 1.5
# A rule is a column border only if it runs down at least this share of the table body.
_RULE_COVERAGE = 0.6
# Words closer than this are one block of text. A space is about 2 to 3 points wide.
_GUTTER = 3.0
# A column edge "cuts" a word if it runs through it, further than this from either end.
_CUT_MARGIN = 1.0
# A word that is a date: it marks the lines that are rows of the table.
_DATE_WORD = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}|[0-9]{1,2}[-/.][0-9]{1,2}[-/.][0-9]{4}")
# A wrapped Details line sits this close under the line above (as a share of the line's height).
_WRAP_GAP = 0.8

# Header names, as normalised word sequences (lower case, letters only).
_ALIASES: dict[str, tuple[tuple[str, ...], ...]] = {
    "receipt": (("receipt", "no"), ("receipt", "number"), ("receipt",)),
    "time": (("completion", "time"),),
    "details": (("details",),),
    "status": (("transaction", "status"), ("status",)),
    "paid_in": (("paid", "in"),),
    "withdrawn": (("withdrawn",), ("withdraw",), ("paid", "out")),
    "balance": (("balance",),),
}
# Status is required: without it a Failed payment would look like money that moved.
_REQUIRED = ("time", "details", "status", "paid_in", "withdrawn", "balance")
_ALIAS_LIST = sorted(
    ((name, alias) for name, aliases in _ALIASES.items() for alias in aliases),
    key=lambda pair: -len(pair[1]),
)
_HEADER_WORDS = frozenset(token for aliases in _ALIASES.values() for a in aliases for token in a)
# A header cell can wrap onto a second line ("Transaction" above "Status"). That second line is
# this close under the first, and holds nothing but header words.
_HEADER_WRAP_GAP = 1.5

# A receipt number: 8 to 12 capital letters and digits. Letters only is allowed: real ones can be.
_RECEIPT = re.compile(r"[A-Z0-9]{8,12}")
_SUMMARY_AMOUNT = re.compile(r"-?[0-9,]+\.[0-9]{2}")
_TIME_OF_DAY = re.compile(r"(?P<h>[0-9]{1,2}):(?P<mi>[0-9]{2})(?::(?P<s>[0-9]{2}))?")
_MONEY_COLUMNS = ("paid_in", "withdrawn", "balance")
# Cells that are read once, on the row's own line. Text in one of them on a line under the row is
# something we cannot place, and a receipt number or an amount is evidence: never drop it.
_ONE_LINE_CELLS = ("receipt", "status", *_MONEY_COLUMNS)
_TIME_FORMATS = (
    re.compile(
        r"(?P<y>[0-9]{4})-(?P<mo>[0-9]{2})-(?P<d>[0-9]{2})"
        r"(?:[ T]+(?P<h>[0-9]{1,2}):(?P<mi>[0-9]{2})(?::(?P<s>[0-9]{2}))?)?"
    ),
    re.compile(
        r"(?P<d>[0-9]{1,2})[-/.](?P<mo>[0-9]{1,2})[-/.](?P<y>[0-9]{4})"
        r"(?:[ T]+(?P<h>[0-9]{1,2}):(?P<mi>[0-9]{2})(?::(?P<s>[0-9]{2}))?)?"
    ),
)


@dataclass(frozen=True)
class _Word:
    text: str
    x0: float
    x1: float
    top: float
    bottom: float


@dataclass
class _Line:
    words: list[_Word]

    @property
    def top(self) -> float:
        return min(word.top for word in self.words)

    @property
    def bottom(self) -> float:
        return max(word.bottom for word in self.words)


@dataclass(frozen=True)
class _Column:
    """A column, with where its HEADER sits. The header may be left-aligned or centred over the
    column, so its position says which column it is, not where the column's edges are."""

    name: str
    x0: float
    x1: float


@dataclass(frozen=True)
class _Rule:
    """A vertical ruled line, or the vertical side of a ruled box, on the page."""

    x: float
    top: float
    bottom: float


@dataclass
class _Table:
    """One table: a header, and every page under it until the header changes."""

    columns: list[_Column]
    rules: list[_Rule]  # the vertical ruled lines of its first page
    top: float  # where the body starts on its first page
    first_page: list[_Line]  # the first page's lines under the header
    pages: list[list[_Line]] = field(default_factory=list)  # every page's lines under the header


@dataclass
class _RawRow:
    row_no: int
    cells: dict[str, str]
    when: tuple[date, datetime | None]
    details: list[str]
    bottom: float


@dataclass
class _Reading:
    rows: list[_RawRow] = field(default_factory=list)
    preamble: list[_Line] = field(default_factory=list)
    words_seen: int = 0
    header_seen: bool = False


def _normalise(text: str) -> str:
    return re.sub(r"[^a-z]", "", text.lower())


def _squash(text: str) -> str:
    return " ".join(text.split())


def _group_lines(words: list[_Word]) -> list[_Line]:
    lines: list[_Line] = []
    anchor = 0.0
    for word in sorted(words, key=lambda w: (w.top, w.x0)):
        if lines and abs(word.top - anchor) <= _LINE_TOLERANCE:
            lines[-1].words.append(word)
        else:
            lines.append(_Line([word]))
            anchor = word.top
    for line in lines:
        line.words.sort(key=lambda w: w.x0)
    return lines


def _is_header_continuation(upper: _Line, lower: _Line) -> bool:
    """Is `lower` the second line of a header whose cells wrap? It sits right under `upper` and
    holds only header words, which a transaction row never does (it has a receipt and a date)."""
    return lower.top - upper.bottom <= _HEADER_WRAP_GAP * (lower.bottom - lower.top) and all(
        _normalise(word.text) in _HEADER_WORDS for word in lower.words
    )


def _header_cells(upper: _Line, lower: _Line | None) -> list[list[_Word]]:
    """The header's cells left to right. A word on the second line joins the cell above it."""
    cells = [[word] for word in upper.words]
    for word in lower.words if lower else []:
        best: list[_Word] | None = None
        best_overlap = 0.0
        for cell in cells:
            overlap = min(word.x1, max(w.x1 for w in cell)) - max(word.x0, min(w.x0 for w in cell))
            if overlap > best_overlap:
                best, best_overlap = cell, overlap
        if best is None:
            cells.append([word])
        else:
            best.append(word)
    cells.sort(key=lambda cell: min(w.x0 for w in cell))
    return cells


def _match_header(cells: list[list[_Word]]) -> list[_Column] | None:
    """The columns named by these header cells, left to right, or None if this is not a header."""
    tokens = [(_normalise(w.text), w) for cell in cells for w in sorted(cell, key=lambda w: w.top)]
    found: dict[str, _Column] = {}
    i = 0
    while i < len(tokens):
        for name, alias in _ALIAS_LIST:
            size = len(alias)
            if tuple(text for text, _ in tokens[i : i + size]) == alias:
                words = [word for _, word in tokens[i : i + size]]
                if name not in found:
                    found[name] = _Column(name, min(w.x0 for w in words), max(w.x1 for w in words))
                i += size
                break
        else:
            i += 1
    if not all(name in found for name in _REQUIRED):
        return None
    return sorted(found.values(), key=lambda column: column.x0)


def _find_header(lines: list[_Line]) -> tuple[int, int, list[_Column]] | None:
    """(first line, last line, columns) of the header on this page, or None. A header may take
    two lines."""
    for i, line in enumerate(lines):
        below = lines[i + 1] if i + 1 < len(lines) else None
        if below is not None and _is_header_continuation(line, below):
            columns = _match_header(_header_cells(line, below))
            if columns:
                return i, i + 1, columns
        columns = _match_header(_header_cells(line, None))
        if columns:
            return i, i, columns
    return None


def _row_lines(lines: list[_Line]) -> list[_Line]:
    """The lines that are rows of the table: they hold a date. Titles, page numbers and
    disclaimers (which can be as wide as the page) are left out."""
    return [line for line in lines if any(_DATE_WORD.fullmatch(w.text) for w in line.words)]


def _cut_words(rows: list[_Line], edges: list[float]) -> int:
    """How many words a set of column edges would cut in two. Right edges cut none."""
    return sum(
        1
        for line in rows
        for word in line.words
        for edge in edges
        if word.x0 + _CUT_MARGIN < edge < word.x1 - _CUT_MARGIN
    )


def _ruled_edges(
    columns: list[_Column], rules: list[_Rule], top: float, bottom: float
) -> list[float] | None:
    """Column edges taken from the table's ruled lines, or None if the lines do not give exactly
    one border between each pair of neighbouring headers."""
    height = bottom - top
    if height <= 0:
        return None
    groups: list[list[_Rule]] = []
    for rule in sorted(rules, key=lambda r: r.x):
        if groups and rule.x - groups[-1][-1].x <= _RULE_MERGE:
            groups[-1].append(rule)
        else:
            groups.append([rule])
    borders: list[float] = []
    for group in groups:
        covered, reached = 0.0, top
        for a, b in sorted((max(r.top, top), min(r.bottom, bottom)) for r in group):
            if b > reached:
                covered += b - max(a, reached)
                reached = b
        if covered >= _RULE_COVERAGE * height:
            borders.append(sum(r.x for r in group) / len(group))
    centres = [(column.x0 + column.x1) / 2 for column in columns]
    edges = []
    for left, right in zip(centres, centres[1:], strict=False):
        between = [x for x in borders if left < x < right]
        if len(between) != 1:
            return None
        edges.append(between[0])
    return edges


def _gap_edges(columns: list[_Column], rows: list[_Line]) -> list[float] | None:
    """Column edges worked out from where the text of the rows sits: blocks of text with a gutter
    between them, each given to the header it lies under. Works whether the headers are left
    aligned, centred or right aligned, because it uses the cells' own positions."""
    blocks: list[list[float]] = []
    for word in sorted((w for line in rows for w in line.words), key=lambda w: w.x0):
        if blocks and word.x0 - blocks[-1][1] < _GUTTER:
            blocks[-1][1] = max(blocks[-1][1], word.x1)
        else:
            blocks.append([word.x0, word.x1])
    owners: list[int] = []
    for x0, x1 in blocks:
        under = [i for i, c in enumerate(columns) if min(x1, c.x1) - max(x0, c.x0) > 0]
        if len(under) > 1:
            return None  # one block of text runs under two headers: it cannot be split by gaps
        if under:
            owners.append(under[0])
        else:  # under no header: the nearest one
            owners.append(min(range(len(columns)), key=lambda i: _distance(x0, x1, columns[i])))
    if any(later < earlier for earlier, later in zip(owners, owners[1:], strict=False)):
        return None
    edges = []
    for j in range(len(columns) - 1):
        left = [block for block, owner in zip(blocks, owners, strict=True) if owner <= j]
        right = [block for block, owner in zip(blocks, owners, strict=True) if owner > j]
        if left and right:
            edges.append((left[-1][1] + right[0][0]) / 2)
        elif right:
            edges.append(right[0][0] - 1.0)
        elif left:
            edges.append(left[-1][1] + 1.0)
        else:
            return None
    return edges


def _distance(x0: float, x1: float, column: _Column) -> float:
    return max(column.x0 - x1, x0 - column.x1, 0.0)


def _column_edges(table: _Table) -> list[float]:
    """Where each column ends: the x of the edge between each column and the next.

    Three readings, best first: the table's ruled lines; the left-aligned header layout (a column
    ends just before the next header); and the gaps between blocks of text. The first that cuts no
    word in two is used; if none does, the one that cuts fewest. Headers are often CENTRED over
    columns whose text is left- or right-aligned, so a header's x is not the column's edge.

    The text of every page under the header is used, not one page: a column that is empty on one
    page (no withdrawals, say) is not empty on the next.
    """
    columns = table.columns
    rows = _row_lines([line for page in table.pages for line in page])
    header_based = [column.x0 - _COLUMN_EDGE_PAD for column in columns[1:]]
    if not rows:
        return header_based
    candidates = []
    first_rows = _row_lines(table.first_page)
    if first_rows:
        ruled = _ruled_edges(
            columns, table.rules, table.top, max(line.bottom for line in first_rows)
        )
        if ruled is not None:
            candidates.append(ruled)
    candidates.append(header_based)
    gaps = _gap_edges(columns, rows)
    if gaps is not None:
        candidates.append(gaps)
    return min(candidates, key=lambda edges: _cut_words(rows, edges))  # first of equals wins


def _split_cells(line: _Line, columns: list[_Column], edges: list[float]) -> dict[str, str]:
    """Put each word in the column it sits in, using the edges between the columns."""
    cells: dict[str, list[str]] = {column.name: [] for column in columns}
    for word in line.words:
        centre = (word.x0 + word.x1) / 2
        index = sum(1 for edge in edges if centre >= edge)
        cells[columns[index].name].append(word.text)
    return {name: _squash(" ".join(parts)) for name, parts in cells.items()}


def _nairobi_to_utc(day: date, hour: str, minute: str, second: str | None) -> datetime | None:
    try:
        local = datetime(
            day.year, day.month, day.day, int(hour), int(minute), int(second or 0), tzinfo=NAIROBI
        )
        return local.astimezone(UTC)
    except (ValueError, OverflowError):  # 31 February, 25:99, or a year too early to convert
        return None


def _parse_time(text: str) -> tuple[date, datetime | None] | None:
    """A Completion Time cell -> (Nairobi calendar date, UTC moment or None if no time)."""
    for pattern in _TIME_FORMATS:
        match = pattern.fullmatch(text)
        if match is None:
            continue
        try:
            day = date(int(match["y"]), int(match["mo"]), int(match["d"]))
        except ValueError:
            return None
        if match["h"] is None:
            return day, None
        moment = _nairobi_to_utc(day, match["h"], match["mi"], match["s"])
        return None if moment is None else (day, moment)
    return None


def _join_wrapped_time(row: _RawRow, text: str) -> bool:
    """A Completion Time cell can wrap: the date on one line, the time on the next. Put the time
    back on the row above. False if the text is not a time, or the row already has one."""
    match = _TIME_OF_DAY.fullmatch(text)
    day, moment = row.when
    if match is None or moment is not None:
        return False
    joined = _nairobi_to_utc(day, match["h"], match["mi"], match["s"])
    if joined is None:
        return False
    row.when = (day, joined)
    return True


def _read_page_rows(
    lines: list[_Line], columns: list[_Column], edges: list[float], reading: _Reading
) -> None:
    current: _RawRow | None = None
    for line in lines:
        cells = _split_cells(line, columns, edges)
        when = _parse_time(cells["time"])
        receipt = cells.get("receipt", "")
        if when is not None:
            if receipt and not _RECEIPT.fullmatch(receipt):
                # A date, but a receipt we do not recognise. Stop rather than drop the row.
                raise LayoutNotRecognised(row_no=len(reading.rows) + 1)
            current = _RawRow(
                row_no=len(reading.rows) + 1,
                cells=cells,
                when=when,
                details=[cells["details"]],
                bottom=line.bottom,
            )
            reading.rows.append(current)
            continue
        if any(char.isdigit() for char in cells["time"]) and _RECEIPT.fullmatch(receipt):
            # Looks like a transaction, but the date is in a form we do not read. Better to stop
            # than to leave a row out of someone's money trail.
            raise LayoutNotRecognised(row_no=len(reading.rows) + 1)
        if current is None or line.top - current.bottom > _WRAP_GAP * (line.bottom - line.top):
            continue  # Not close under a row: a footer, a page number, a stray note.

        # A line close under a row belongs to that row. Read what we can, and stop on anything we
        # cannot place rather than drop it: an amount, a time or a receipt number lost here
        # changes the money trail. Only Details (and a wrapped time) may continue on a second line.
        present = {name: text for name, text in cells.items() if text}
        if any(name in present for name in _ONE_LINE_CELLS):
            raise LayoutNotRecognised(row_no=current.row_no)
        if "time" in present and not _join_wrapped_time(current, present["time"]):
            raise LayoutNotRecognised(row_no=current.row_no)
        if "details" in present:
            current.details.append(present["details"])
        if "details" in present or "time" in present:
            current.bottom = line.bottom


def _same_columns(a: list[_Column], b: list[_Column]) -> bool:
    """The same header again (a repeated header sits at the same place on every page)."""
    return [c.name for c in a] == [c.name for c in b] and all(
        abs(x.x0 - y.x0) <= 2.0 and abs(x.x1 - y.x1) <= 2.0 for x, y in zip(a, b, strict=True)
    )


def _read_statement(pdf_bytes: bytes) -> _Reading:
    reading = _Reading()
    tables: list[_Table] = []
    rows_started = False
    try:
        with pdfplumber.open(io.BytesIO(pdf_bytes)) as pdf:
            for page in pdf.pages:
                words = [
                    _Word(w["text"], w["x0"], w["x1"], w["top"], w["bottom"])
                    for w in page.extract_words()
                ]
                reading.words_seen += len(words)
                lines = _group_lines(words)
                header = _find_header(lines)
                if header is not None:
                    first, last, columns = header
                    reading.header_seen = True
                    if not rows_started:
                        reading.preamble.extend(lines[:first])
                    data = lines[last + 1 :]
                    if tables and _same_columns(tables[-1].columns, columns):
                        table = tables[-1]
                    else:
                        rules = [
                            _Rule((edge["x0"] + edge["x1"]) / 2, edge["top"], edge["bottom"])
                            for edge in page.vertical_edges
                        ]
                        table = _Table(columns, rules, lines[last].bottom, data)
                        tables.append(table)
                else:
                    data = lines
                    if not tables:
                        reading.preamble.extend(lines)
                        continue
                    table = tables[-1]  # a page with no header carries on the table before it
                table.pages.append(data)
                rows_started = rows_started or bool(_row_lines(data))
        for table in tables:
            edges = _column_edges(table)
            for data in table.pages:
                _read_page_rows(data, table.columns, edges, reading)
    except (PdfminerException, MalformedPDFException, PSException):
        # pikepdf opened the file, but its pages cannot be decoded (a damaged stream, say). That
        # will not change on a retry, so it is a file we cannot read, not an internal error.
        raise NotAPdf from None
    return reading


def _find(tokens: list[str], *words: str) -> int | None:
    """Where the run of `words` starts in `tokens`, or None."""
    size = len(words)
    for i in range(len(tokens) - size + 1):
        if tokens[i : i + size] == list(words):
            return i
    return None


def _summary_totals(lines: list[_Line]) -> tuple[int, int] | None:
    """The TOTAL line of the optional summary table: (paid in, paid out) in cents, or None."""
    paid_in_first = True
    totals: tuple[int, int] | None = None
    for line in lines:
        tokens = [_normalise(word.text) for word in line.words]
        at_in = _find(tokens, "paid", "in")
        at_out = _find(tokens, "paid", "out")
        if at_out is None:
            at_out = _find(tokens, "withdrawn")
        if at_in is not None and at_out is not None:
            paid_in_first = at_in < at_out
        if tokens and tokens[0].startswith("total"):
            try:
                amounts = [
                    abs(parse_cents(word.text))
                    for word in line.words
                    if _SUMMARY_AMOUNT.fullmatch(word.text)
                ]
            except MoneyError:
                # The summary is only a cross-check. A figure we cannot read means the totals are
                # unknown (totals_match None), not that the statement itself cannot be read.
                totals = None
                continue
            if len(amounts) >= 2:
                first, second = amounts[-2], amounts[-1]
                totals = (first, second) if paid_in_first else (second, first)
    return totals


def _counterparty(details: str) -> str | None:
    """The party named after the first ' - ' ('Customer Transfer to - 2547***123 NAME')."""
    _, separator, rest = details.partition(" - ")
    return (rest.strip() or None) if separator else None


def _build_row(raw: _RawRow) -> StatementRow:
    cells = raw.cells
    day, moment = raw.when
    details = _squash(" ".join(raw.details))
    balance_text = cells["balance"]
    try:
        return StatementRow(
            row_no=raw.row_no,
            receipt_no=cells.get("receipt") or None,
            occurred_on=day,
            completed_at=moment,
            details=details,
            status=cells.get("status") or None,
            paid_in_cents=parse_amount_cents(cells["paid_in"]),
            withdrawn_cents=parse_amount_cents(cells["withdrawn"]),
            balance_cents=parse_cents(balance_text) if balance_text else None,
            counterparty=_counterparty(details),
        )
    except (MoneyError, ValidationError):
        raise LayoutNotRecognised(row_no=raw.row_no) from None


def _is_completed(row: StatementRow) -> bool:
    # The Status column is required, so a blank status is not "Completed". Such a row goes to
    # skipped_rows where it is seen, and the balance check says if money did move.
    return row.status is not None and row.status.casefold() == "completed"


def parse_mpesa_pdf(data: bytes, password: str | None) -> ParseResult:
    """PDF bytes plus the password the user typed -> rows, with a balance check.

    Raises a DocsvcError (see errors.py) with a stable code when the file cannot be read.
    """
    reading = _read_statement(decrypt_pdf(data, password))
    if reading.words_seen == 0:
        raise NoTextLayer
    if not reading.header_seen or not reading.rows:
        raise LayoutNotRecognised

    everything = [_build_row(raw) for raw in reading.rows]
    rows = [row for row in everything if _is_completed(row)]
    skipped = [row for row in everything if not _is_completed(row)]

    check = reconcile(rows)
    totals = _summary_totals(reading.preamble)
    totals_match: bool | None = None
    if totals is not None:
        totals_match = (
            sum(row.paid_in_cents for row in rows) == totals[0]
            and sum(row.withdrawn_cents for row in rows) == totals[1]
        )
    return ParseResult(
        rows=rows,
        skipped_rows=skipped,
        order=check.order,
        reconciled=check.reconciled,
        first_mismatch_row_no=check.first_mismatch_row_no,
        broken_row_nos=check.broken_row_nos,
        checked_links=check.checked_links,
        totals_match=totals_match,
    )
