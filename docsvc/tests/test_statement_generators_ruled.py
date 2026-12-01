"""The second M-Pesa layout (generators/mpesa_ruled.py): is it as measured, and is its truth right?

Two kinds of check:
  - the ground truth, worked out again here with plain integer arithmetic;
  - the PDF itself, read back with pdfplumber: where the column lines are (as a share of the page
    width), how the header is drawn, how each cell is aligned, and that the printed text is what
    the ground truth says.
Nothing here uses a parser: the PDFs are read at the level of words and lines.
"""

import io
import json
import re
from collections import Counter
from collections.abc import Iterator
from datetime import datetime
from pathlib import Path
from typing import Any

import pdfplumber
import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from generators import DEFAULT_SEED, generate
from generators.mpesa import build_mpesa
from generators.mpesa_ruled import (
    COUNT,
    EVENTS,
    GROUPS,
    TAMPERED,
    _build_rows,
    _printed_oldest_first,
    build_mpesa_ruled,
)
from generators.pdfkit import BANNER, PAGE_HEIGHT, PAGE_WIDTH
from generators.rng import Rng
from parsers.pdf import decrypt_pdf

# What was measured on the real statement, as a share of the page width. Typed here again, not
# imported, so that changing the generator's numbers cannot quietly change what is checked.
COLUMN_LEFT_PCT = (6.0, 14.9, 32.4, 58.8, 67.6, 76.3, 85.1)
RIGHT_EDGE_PCT = 94.0
EDGES = [pct * PAGE_WIDTH / 100 for pct in (*COLUMN_LEFT_PCT, RIGHT_EDGE_PCT)]
CELL_PAD = 3
ROW_HEIGHT = 13  # a one-line data row: 9 points of leading and 2 above and below
RECEIPT = re.compile(r"ZZ[A-Z0-9]{8}")
BRANDS = re.compile(r"safaricom|m-?pesa|equity|kcb|co-?op", re.IGNORECASE)
IDS = [f"mpesa-ruled-{n + 1:03d}" for n in range(COUNT)]
HEADER_CELLS = [
    ("Receipt", "No."),
    ("Completion", "Time"),
    ("Details",),
    ("Transaction", "Status"),
    ("Paid", "In"),
    ("Withdrawn",),
    ("Balance",),
]


def fmt(cents: int) -> str:
    """Cents -> '1,234.50', or '-1,234.50'. Written again here, not taken from the generator."""
    sign = "-" if cents < 0 else ""
    return f"{sign}{abs(cents) // 100:,}.{abs(cents) % 100:02d}"


class Built:
    def __init__(self, number: int) -> None:
        pdf, truth = build_mpesa_ruled(DEFAULT_SEED, number)
        self.data = pdf.data
        self.truth: dict[str, Any] = json.loads(json.dumps(truth))
        opened = decrypt_pdf(self.data, self.truth["password"])
        self.pdf = pdfplumber.open(io.BytesIO(opened))
        self.pages = self.pdf.pages


@pytest.fixture(scope="module")
def statements() -> Iterator[list[Built]]:
    built = [Built(number) for number in range(COUNT)]
    yield built
    for item in built:
        item.pdf.close()


# ---------------------------------------------------------------- the set and the default set


def test_the_set_has_12_statements_with_every_case_in_it(statements: list[Built]):
    truths = [item.truth for item in statements]
    assert [t["id"] for t in truths] == IDS
    assert all(t["kind"] == "mpesa" and t["layout"] == "ruled" and t["synthetic"] for t in truths)
    cases = Counter(case for t in truths for case in t["cases"])
    wanted = [
        "newest_first", "oldest_first", "multi_page", "header_repeated", "header_not_repeated",
        "overdraft_group", "group_not_in_balance_order", "negative_balance", "not_completed_row",
        "charge_rows_share_receipt", "wrapped_details", "tampered_balance", "ruled_grid",
        "centred_header", "right_aligned_amounts",
    ]  # fmt: skip
    for case in wanted:
        assert cases[case] >= 2, case
    assert Counter(len(t["groups"]) for t in truths) == {0: 3, 1: 3, 2: 3, 3: 3}
    tampered = {t["id"] for t in truths if "tampered_balance" in t["cases"]}
    assert tampered == {IDS[number] for number in TAMPERED}
    assert {t["page_count"] for t in truths} == {1, 2, 3}


def test_the_same_seed_gives_the_same_bytes():
    first, truth_first = build_mpesa_ruled(DEFAULT_SEED, 3)
    second, truth_second = build_mpesa_ruled(DEFAULT_SEED, 3)
    assert first.data == second.data and truth_first == truth_second
    assert build_mpesa_ruled(DEFAULT_SEED + 1, 3)[0].data != first.data


def test_the_default_set_is_unchanged_and_the_ruled_set_is_added_after_it_on_request(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    # A small set keeps this quick. test_statement_generators.py still pins the default manifest
    # to exactly the 40 + 10 ids.
    monkeypatch.setattr(generate, "MPESA_COUNT", 2)
    monkeypatch.setattr(generate, "BANK_COUNT", 1)
    plain, extended = tmp_path / "plain", tmp_path / "extended"
    generate.generate_all(plain, DEFAULT_SEED)
    generate.generate_all(extended, DEFAULT_SEED, ruled=True)

    plain_manifest = json.loads((plain / "manifest.json").read_text(encoding="utf-8"))
    extended_manifest = json.loads((extended / "manifest.json").read_text(encoding="utf-8"))
    plain_ids = [item["id"] for item in plain_manifest["statements"]]
    assert plain_ids == ["mpesa-001", "mpesa-002", "bank-001"]
    assert [item["id"] for item in extended_manifest["statements"]] == plain_ids + IDS
    for path in plain.iterdir():
        if path.suffix in (".pdf", ".json") and path.name != "manifest.json":
            assert path.read_bytes() == (extended / path.name).read_bytes(), path.name


def test_the_first_layout_still_looks_the_way_it_did():
    pdf, truth = build_mpesa(DEFAULT_SEED, 0)
    opened = decrypt_pdf(pdf.data, truth["password"])
    with pdfplumber.open(io.BytesIO(opened)) as doc:
        page = doc.pages[0]
        left = min(edge["x0"] for edge in page.vertical_edges if edge["height"] > 10)
        assert abs(left - 28) < 0.5, "the first layout's table still starts at its 28 point margin"
        number = next(w for w in page.extract_words() if w["text"] == "Page")
        assert number["top"] > PAGE_HEIGHT - 30, "and its page number is still at the bottom"


# ---------------------------------------------------------------- the ground truth, again


def test_every_amount_in_the_truth_is_an_integer_number_of_cents(statements: list[Built]):
    def walk(value: Any, path: str) -> None:
        if isinstance(value, dict):
            for key, inner in value.items():
                if key.endswith("_cents"):
                    assert type(inner) is int, f"{path}.{key} is {inner!r}"
                walk(inner, f"{path}.{key}")
        elif isinstance(value, list):
            for position, inner in enumerate(value):
                walk(inner, f"{path}[{position}]")

    for item in statements:
        walk(item.truth, item.truth["id"])


def test_the_posting_order_chain_balances_exactly_and_the_printed_one_only_when_untampered(
    statements: list[Built],
):
    for item in statements:
        truth = item.truth
        by_seq = sorted(truth["rows"], key=lambda row: row["seq"])
        assert [row["seq"] for row in by_seq] == list(range(1, len(by_seq) + 1))

        balance = truth["opening_balance_cents"]
        for row in by_seq:
            if row["counts_toward_balance"]:
                balance += row["paid_in_cents"] - row["withdrawn_cents"]
            else:
                assert row["withdrawn_cents"] > 0, "a Failed row lists its amount, moves nothing"
            assert row["true_balance_cents"] == balance, (truth["id"], row["seq"])
        assert truth["closing_balance_cents"] == balance

        breaks: list[int] = []
        previous: int | None = None  # the printed balance of the last Completed row
        for row in by_seq:
            if not row["counts_toward_balance"]:
                continue
            moved = row["paid_in_cents"] - row["withdrawn_cents"]
            if previous is not None and row["printed_balance_cents"] != previous + moved:
                breaks.append(row["row_no"])
            previous = row["printed_balance_cents"]
        assert truth["balance_break_row_nos"] == sorted(breaks), truth["id"]
        assert truth["reconciles"] is (not breaks)
        assert truth["reconciles"] is ("tampered_balance" not in truth["cases"])


def test_the_summary_and_the_totals_are_the_sums_of_the_completed_rows(statements: list[Built]):
    for item in statements:
        truth = item.truth
        done = [row for row in truth["rows"] if row["counts_toward_balance"]]
        assert truth["summary_total_paid_in_cents"] == sum(r["paid_in_cents"] for r in done)
        assert truth["summary_total_withdrawn_cents"] == sum(r["withdrawn_cents"] for r in done)
        for entry in truth["summary"]:
            of_type = [row for row in done if row["kind"] == entry["type"]]
            assert entry["paid_in_cents"] == sum(r["paid_in_cents"] for r in of_type)
            assert entry["withdrawn_cents"] == sum(r["withdrawn_cents"] for r in of_type)
        assert {e["type"] for e in truth["summary"]} == {row["kind"] for row in done}
        net = truth["summary_total_paid_in_cents"] - truth["summary_total_withdrawn_cents"]
        assert truth["opening_balance_cents"] + net == truth["closing_balance_cents"]


def test_an_overdraft_group_shares_a_receipt_and_a_time_and_is_not_in_balance_order(
    statements: list[Built],
):
    seen: Counter[str] = Counter()
    for item in statements:
        truth = item.truth
        rows = {row["seq"]: row for row in truth["rows"]}
        for group in truth["groups"]:
            seen[group["kind"]] += 1
            members = [rows[seq] for seq in group["seqs_in_posting_order"]]
            assert len(members) == (3 if group["kind"] == "overdraft_payment" else 2)
            assert len({row["receipt_no"] for row in members}) == 1
            assert len({row["completed_at_local"] for row in members}) == 1
            assert all(row["group_id"] == group["group_id"] for row in members)
            assert all(row["counts_toward_balance"] for row in members)

            nos = group["row_nos_in_print_order"]
            assert nos == list(range(nos[0], nos[0] + len(nos))), "a group prints in one block"
            balance_order = sorted(
                group["seqs_in_print_order"], reverse=truth["print_order"] == "newest_first"
            )
            assert group["seqs_in_print_order"] != balance_order, "not in balance order"
            assert group["printed_in_balance_order"] is False

            if group["kind"] == "overdraft_payment":
                advance, payment, charge = members
                assert advance["kind"] == "overdraft_advance" and advance["paid_in_cents"] > 0
                assert payment["kind"] in ("paybill", "buy_goods")
                assert charge["kind"] == "overdraft_charge" and charge["withdrawn_cents"] > 0
                assert (
                    advance["paid_in_cents"]
                    <= payment["withdrawn_cents"] + charge["withdrawn_cents"]
                )
            else:
                received, repayment = members
                assert received["kind"] == "received"
                assert repayment["kind"] == "overdraft_repayment"
                assert 0 < repayment["withdrawn_cents"] <= received["paid_in_cents"]
    assert seen["overdraft_payment"] >= 4 and seen["overdraft_repayment"] >= 1, seen


def test_a_neighbours_only_check_sees_a_break_inside_every_group(statements: list[Built]):
    honest_with_groups = 0
    for item in statements:
        truth = item.truth
        strict = set(truth["strict_break_row_nos"])
        if truth["groups"]:
            in_groups = {no for g in truth["groups"] for no in g["row_nos_in_print_order"]}
            assert strict & in_groups, truth["id"]
            honest_with_groups += truth["reconciles"]
        elif truth["reconciles"]:
            assert not strict, f"{truth['id']}: no group and no tampering, so no break"
    assert honest_with_groups >= 6, "honest statements that look broken to a neighbours-only check"


def test_balances_can_be_negative(statements: list[Built]):
    negative = [
        row for item in statements for row in item.truth["rows"] if row["printed_balance_cents"] < 0
    ]
    assert len(negative) >= 6


def test_rows_print_in_time_order_in_the_direction_the_statement_says(statements: list[Built]):
    for item in statements:
        times = [row["completed_at_utc"] for row in item.truth["rows"]]
        want = sorted(times, reverse=item.truth["print_order"] == "newest_first")
        assert times == want, item.truth["id"]


# ---------------------------------------------------------------- the PDF, read back


def receipt_words(page: Any) -> list[dict[str, Any]]:
    """One word per table row: the receipt number, found by its shape in the first column."""
    return sorted(
        (
            w
            for w in page.extract_words()
            if RECEIPT.fullmatch(w["text"]) and EDGES[0] <= w["x0"] < EDGES[1]
        ),
        key=lambda w: w["top"],
    )


def table_lines(page: Any) -> list[float]:
    """The y of every horizontal line as wide as the table (the table's, and the footer band's)."""
    width = EDGES[-1] - EDGES[0]
    return sorted({round(e["top"], 1) for e in page.horizontal_edges if e["width"] > width - 1})


def test_every_page_says_it_is_synthetic_and_has_its_page_number_top_right(
    statements: list[Built],
):
    for item in statements:
        assert len(item.pages) == item.truth["page_count"]
        for number, page in enumerate(item.pages, start=1):
            text = page.extract_text()
            assert BANNER in text
            assert f"Page {number} of {len(item.pages)}" in text
            words = page.extract_words()
            label = next(w for w in words if w["text"] == "Page")
            assert label["top"] < 40, "at the top"
            on_that_line = [w for w in words if abs(w["top"] - label["top"]) < 2]
            assert abs(max(w["x1"] for w in on_that_line) - EDGES[-1]) < 1.0, "at the right"


def test_nothing_on_a_page_is_an_image_a_stamp_or_a_brand(statements: list[Built]):
    for item in statements:
        for page in item.pages:
            assert page.images == [] and page.curves == []
            assert not BRANDS.search(page.extract_text()), item.truth["id"]


def test_the_column_lines_sit_at_the_measured_share_of_the_page_width(statements: list[Built]):
    for item in statements:
        for page in item.pages:
            xs = sorted({e["x0"] for e in page.vertical_edges if e["height"] >= 12})
            for pct in (*COLUMN_LEFT_PCT, RIGHT_EDGE_PCT):
                near = [x for x in xs if abs(x / PAGE_WIDTH * 100 - pct) <= 0.3]
                assert near, f"{item.truth['id']}: no column line within 0.3% of {pct}%"


def test_there_is_a_line_under_every_row(statements: list[Built]):
    for item in statements:
        truth = item.truth
        rows_seen = 0
        for number, page in enumerate(item.pages, start=1):
            rows_here = len(receipt_words(page))
            rows_seen += rows_here
            has_header = number == 1 or truth["header_repeated_on_later_pages"]
            # a line above and below every row, plus the footer band's top and bottom
            assert len(table_lines(page)) == rows_here + int(has_header) + 1 + 2, (
                truth["id"],
                number,
            )
        assert rows_seen == len(truth["rows"])


def header_words(page: Any) -> list[dict[str, Any]]:
    labels = {word for cell in HEADER_CELLS for word in cell}
    top = next((w["top"] for w in page.extract_words() if w["text"] == "Completion"), None)
    if top is None:
        return []
    words = page.extract_words(extra_attrs=["fontname", "non_stroking_color"])
    return [w for w in words if abs(w["top"] - top) < 14 and w["text"] in labels]


def test_the_header_is_a_filled_band_of_white_bold_centred_text_about_1_6_rows_tall(
    statements: list[Built],
):
    for item in statements:
        page = item.pages[0]
        width = EDGES[-1] - EDGES[0]
        bands = [
            r for r in page.rects if r["fill"] and r["width"] > width - 1 and 15 < r["height"] < 30
        ]
        assert bands, item.truth["id"]
        band = bands[0]
        assert abs(band["x0"] - EDGES[0]) < 0.5 and abs(band["x1"] - EDGES[-1]) < 0.5
        assert 1.5 <= band["height"] / ROW_HEIGHT <= 1.7, f"{band['height'] / ROW_HEIGHT:.2f} rows"
        assert not all(c > 0.9 for c in band["non_stroking_color"]), "filled with colour"

        words = header_words(page)
        assert sorted(w["text"] for w in words) == sorted(w for cell in HEADER_CELLS for w in cell)
        for word in words:
            assert "Bold" in word["fontname"], word["text"]
            assert all(c > 0.99 for c in word["non_stroking_color"]), "white text"

        for column, labels in enumerate(HEADER_CELLS):
            want = (EDGES[column] + EDGES[column + 1]) / 2
            lines: dict[int, list[dict[str, Any]]] = {}
            for word in words:
                if word["text"] in labels:
                    lines.setdefault(round(word["top"]), []).append(word)
            for line in lines.values():  # each line of a cell is centred on its own
                centre = (min(w["x0"] for w in line) + max(w["x1"] for w in line)) / 2
                assert abs(centre - want) < 1.0, (item.truth["id"], labels, centre, want)

        tops = {w["text"]: w["top"] for w in words}
        assert tops["Transaction"] < tops["Details"] < tops["Status"], "only this cell wraps"
        assert len({round(tops[t]) for t in ("Receipt", "Details", "Balance", "Withdrawn")}) == 1


def test_the_header_repeats_on_later_pages_only_when_the_truth_says_so(statements: list[Built]):
    for item in statements:
        for page in item.pages[1:]:
            has_header = any(w["text"] == "Completion" for w in page.extract_words())
            assert has_header == item.truth["header_repeated_on_later_pages"], item.truth["id"]


def cells_of_printed_rows(item: Built) -> list[dict[int, list[dict[str, Any]]]]:
    """For every row, in print order: the words in each column, put there by where they sit."""
    result: list[dict[int, list[dict[str, Any]]]] = []
    for page in item.pages:
        words = page.extract_words()
        lines = table_lines(page)
        for receipt in receipt_words(page):
            top = receipt["top"]
            bottom = min(y for y in lines if y > top + 4)
            cells: dict[int, list[dict[str, Any]]] = {column: [] for column in range(7)}
            for word in words:
                if top - 1 <= word["top"] < bottom - 1:
                    centre = (word["x0"] + word["x1"]) / 2
                    cells[max(i for i in range(7) if EDGES[i] <= centre)].append(word)
            result.append(cells)
    return result


def test_text_is_left_aligned_and_numbers_are_right_aligned_in_their_columns(
    statements: list[Built],
):
    for item in statements:
        for cells in cells_of_printed_rows(item):
            for column in (0, 1, 2, 3):
                for line_top in {round(w["top"]) for w in cells[column]}:
                    first = min(
                        (w for w in cells[column] if round(w["top"]) == line_top),
                        key=lambda w: w["x0"],
                    )
                    assert abs(first["x0"] - (EDGES[column] + CELL_PAD)) < 0.7, (
                        item.truth["id"], column, first["text"], first["x0"],
                    )  # fmt: skip
            for column in (4, 5, 6):
                for word in cells[column]:
                    assert abs(word["x1"] - (EDGES[column + 1] - CELL_PAD)) < 0.7, (
                        item.truth["id"], column, word["text"],
                    )  # fmt: skip


def test_every_printed_cell_is_what_the_ground_truth_says(statements: list[Built]):
    for item in statements:
        printed = cells_of_printed_rows(item)
        expected_rows = item.truth["rows"]
        assert len(printed) == len(expected_rows), item.truth["id"]
        for cells, expected in zip(printed, expected_rows, strict=True):

            def text(column: int, cells: dict[int, list[dict[str, Any]]] = cells) -> str:
                ordered = sorted(cells[column], key=lambda w: (round(w["top"]), w["x0"]))
                return " ".join(w["text"] for w in ordered)

            assert text(0) == expected["receipt_no"]
            assert text(1) == expected["completed_at_local"]
            assert text(2) == " ".join(expected["details_lines"])
            assert text(3) == expected["status"]
            assert text(4) == (fmt(expected["paid_in_cents"]) if expected["paid_in_cents"] else "")
            withdrawn = fmt(-expected["withdrawn_cents"]) if expected["withdrawn_cents"] else ""
            assert text(5) == withdrawn
            assert text(6) == fmt(expected["printed_balance_cents"])
            assert len({round(w["top"]) for w in cells[2]}) == len(expected["details_lines"])
            assert len({round(w["top"]) for w in cells[1]}) == 1, "the time is on one line"


def test_the_page_one_blocks_come_in_the_measured_order(statements: list[Built]):
    for item in statements:
        page = item.pages[0]
        words = page.extract_words(extra_attrs=["fontname"])
        top = {w["text"]: w["top"] for w in words if w["text"] in ("SUMMARY", "DETAILED", "MOBILE")}
        assert top["MOBILE"] < top["SUMMARY"] < top["DETAILED"]
        text = page.extract_text()
        assert "Customer Name:" in text and "Mobile Number:" in text
        assert re.search(r"TRANSACTION TYPE\s+PAID IN\s+PAID OUT", text)
        assert "TOTAL" in text and "TOTAL:" not in text
        total = [w for w in words if w["text"] == "TOTAL"]
        assert len(total) == 1 and "Bold" in total[0]["fontname"]
        assert top["SUMMARY"] < total[0]["top"] < top["DETAILED"]
        assert "Disclaimer:" in item.pages[-1].extract_text()


def test_a_footer_band_is_drawn_on_every_page(statements: list[Built]):
    width = EDGES[-1] - EDGES[0]
    for item in statements:
        for page in item.pages:
            bands = [
                r for r in page.rects
                if r["fill"] and r["top"] > PAGE_HEIGHT - 30 and r["width"] > width - 1
            ]  # fmt: skip
            assert len(bands) == 1, item.truth["id"]
            chars = [c for c in page.chars if c["top"] > PAGE_HEIGHT - 30]
            assert chars and all(c["non_stroking_color"][0] > 0.99 for c in chars), "white on band"


# ---------------------------------------------------------------- the row builder, at random


@given(seed=st.integers(0, 10**6), number=st.integers(0, COUNT - 1))
@settings(max_examples=60, deadline=None)
def test_for_any_seed_the_rows_balance_in_posting_order_and_groups_are_well_formed(
    seed: int, number: int
):
    opening = 1_000_000
    rows = _build_rows(Rng(seed, "mpesa-ruled", number), number, opening, datetime(2025, 1, 6, 8))

    balance, owed = opening, 0
    for position, row in enumerate(rows, start=1):
        assert row.seq == position
        assert row.paid_in >= 0 and row.withdrawn >= 0 and not (row.paid_in and row.withdrawn)
        if row.counts:
            balance += row.paid_in - row.withdrawn
        assert row.balance == balance
        if row.kind == "overdraft_advance":
            owed += row.paid_in
        if row.kind == "overdraft_repayment":
            owed -= row.withdrawn
        assert owed >= 0, "never repay more than is owed"

    group_ids = sorted({row.group for row in rows if row.group is not None})
    assert len(group_ids) == GROUPS[(number // len(EVENTS)) % len(GROUPS)]
    for group in group_ids:
        members = [row for row in rows if row.group == group]
        assert len(members) in (2, 3)
        first = members[0].seq
        assert [row.seq for row in members] == list(range(first, first + len(members)))
        assert len({row.receipt for row in members}) == 1
        assert len({row.moment for row in members}) == 1

    printed = _printed_oldest_first(rows)
    assert sorted(row.seq for row in printed) == [row.seq for row in rows]
    for group in group_ids:
        order = [row.seq for row in printed if row.group == group]
        # Printed oldest first, the group reads `order`; printed newest first, it reads the reverse.
        # Either way it is out of balance order exactly when `order` is not ascending.
        assert order != sorted(order)
