"""Tests for eval/generators: the synthetic statement sets that the parsers are checked against.

The ground-truth JSON is what every parser is measured by, so these tests re-check it with their
own plain-integer arithmetic instead of trusting the generator's helpers.
"""

import json
import re
import subprocess
import sys
from datetime import datetime, timedelta
from decimal import Decimal
from io import BytesIO
from pathlib import Path
from typing import Any

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st
from pypdf import PasswordType, PdfReader

from generators import DEFAULT_SEED, generate_all
from generators import bank as bank_module
from generators import mpesa as mpesa_module
from generators.amounts import format_cents, kes
from generators.generate import BANK_COUNT, MPESA_COUNT
from generators.pdfkit import BANNER, TABLE_WIDTH, check_fits, wrap_text
from generators.rng import Rng

MPESA_IDS = [f"mpesa-{n + 1:03d}" for n in range(MPESA_COUNT)]
BANK_IDS = [f"bank-{n + 1:03d}" for n in range(BANK_COUNT)]
NAIROBI_OFFSET = timedelta(hours=3)
BRAND_WORDS = re.compile(
    r"\b(?:safaricom|m-pesa|mpesa|equity|kcb|co-?operative|family bank"
    r"|absa|stanbic|ncba|i&m|dtb)\b",
    re.IGNORECASE,
)  # whole words only: random receipt numbers can contain letters like KCB by chance


@pytest.fixture(scope="module")
def statements(tmp_path_factory: pytest.TempPathFactory) -> Path:
    folder = tmp_path_factory.mktemp("statements")
    generate_all(folder, DEFAULT_SEED)
    return folder


def truth_of(folder: Path, statement_id: str) -> dict[str, Any]:
    return json.loads((folder / f"{statement_id}.json").read_text(encoding="utf-8"))


def read_pdf(folder: Path, truth: dict[str, Any]) -> list[str]:
    """The text of each page, opened with the right password."""
    reader = PdfReader(BytesIO((folder / f"{truth['id']}.pdf").read_bytes()))
    if truth["encrypted"]:
        assert reader.decrypt(truth["password"]) != PasswordType.NOT_DECRYPTED
    return [page.extract_text() for page in reader.pages]


def cents_text(cents: int) -> str:
    """Own money formatter for the tests: 12345067 -> '123,450.67', integers only."""
    whole, fraction = divmod(abs(cents), 100)
    return f"{'-' if cents < 0 else ''}{whole:,}.{fraction:02d}"


# ---------------------------------------------------------------- the set as a whole


def test_the_set_has_40_mpesa_and_10_bank_statements_each_with_ground_truth(statements: Path):
    for statement_id in MPESA_IDS + BANK_IDS:
        assert (statements / f"{statement_id}.pdf").stat().st_size > 1000
        truth = truth_of(statements, statement_id)
        assert truth["id"] == statement_id
        assert truth["synthetic"] is True
        assert truth["rows"], "ground truth lists every row"
    manifest = json.loads((statements / "manifest.json").read_text(encoding="utf-8"))
    assert [item["id"] for item in manifest["statements"]] == MPESA_IDS + BANK_IDS
    assert (statements / ".gitignore").read_text(encoding="utf-8").strip() == "*"


def test_same_seed_gives_identical_bytes_for_every_file(statements: Path, tmp_path: Path):
    generate_all(tmp_path, DEFAULT_SEED)
    names = sorted(path.name for path in statements.iterdir())
    assert names == sorted(path.name for path in tmp_path.iterdir())
    for name in names:
        assert (statements / name).read_bytes() == (tmp_path / name).read_bytes(), name


def test_another_seed_gives_different_statements():
    first_pdf, first_truth = mpesa_module.build_mpesa(DEFAULT_SEED, 0)
    other_pdf, other_truth = mpesa_module.build_mpesa(DEFAULT_SEED + 1, 0)
    assert first_pdf.data != other_pdf.data
    assert first_truth["rows"] != other_truth["rows"]
    first_bank, _ = bank_module.build_bank(DEFAULT_SEED, 0)
    other_bank, _ = bank_module.build_bank(DEFAULT_SEED + 1, 0)
    assert first_bank.data != other_bank.data


def test_every_money_field_in_the_ground_truth_is_an_integer_number_of_cents(statements: Path):
    def walk(value: Any, key: str = "") -> None:
        if isinstance(value, dict):
            for name, inner in value.items():
                walk(inner, name)
        elif isinstance(value, list):
            for inner in value:
                walk(inner, key)
        elif key.endswith("_cents"):
            assert isinstance(value, int) and not isinstance(value, bool), (key, value)

    for statement_id in MPESA_IDS + BANK_IDS:
        walk(truth_of(statements, statement_id))


def test_every_awkward_case_appears_in_the_set(statements: Path):
    mpesa_cases = {c for i in MPESA_IDS for c in truth_of(statements, i)["cases"]}
    assert mpesa_cases >= {
        "oldest_first", "newest_first", "withdrawn_plain", "withdrawn_negative",
        "blank_cells", "zero_cells", "multi_page", "wrapped_details", "not_completed_row",
        "charge_rows_share_receipt", "tampered_balance", "encrypted",
    }  # fmt: skip
    bank_cases = {c for i in BANK_IDS for c in truth_of(statements, i)["cases"]}
    assert bank_cases >= {
        "balance_plain", "balance_cr", "balance_cr_dr", "overdrawn", "multi_line_description",
        "multi_page", "charge_rows_share_reference", "tampered_balance", "encrypted",
        "unencrypted", "blank_cells", "zero_cells",
    }  # fmt: skip
    reconcile = [truth_of(statements, i)["reconciles"] for i in MPESA_IDS + BANK_IDS]
    assert reconcile.count(False) == 3, "two M-Pesa and one bank statement are tampered"


def test_the_script_runs_on_its_own():
    script = Path(__file__).resolve().parents[2] / "eval" / "generators" / "generate.py"
    result = subprocess.run([sys.executable, str(script), "--help"], capture_output=True, text=True)
    assert result.returncode == 0
    assert "--out" in result.stdout


# ---------------------------------------------------------------- M-Pesa ground truth


@pytest.mark.parametrize("statement_id", MPESA_IDS)
def test_mpesa_ground_truth_reconciles_by_independent_arithmetic(
    statements: Path, statement_id: str
):
    truth = truth_of(statements, statement_id)
    rows = sorted(truth["rows"], key=lambda row: row["seq"])
    counted = [row for row in rows if row["counts_toward_balance"]]

    # Opening + every Paid In - every Withdrawn = closing, on the true balances.
    paid_in = sum(row["paid_in_cents"] for row in counted)
    withdrawn = sum(row["withdrawn_cents"] for row in counted)
    assert truth["opening_balance_cents"] + paid_in - withdrawn == truth["closing_balance_cents"]

    # The true balance after each row is exactly the previous balance plus its amounts.
    balance = truth["opening_balance_cents"]
    for row in rows:
        if row["counts_toward_balance"]:
            balance += row["paid_in_cents"] - row["withdrawn_cents"]
        assert row["true_balance_cents"] == balance
        assert row["true_balance_cents"] >= 0

    # The printed balance equals the true balance except on a tampered row, and where it breaks
    # the chain the ground truth must say so.
    tampered = [row["row_no"] for row in rows if "tampered_balance" in row["flags"]]
    for row in rows:
        if row["row_no"] not in tampered and row["counts_toward_balance"]:
            assert row["printed_balance_cents"] == row["true_balance_cents"]
    breaks = []
    previous = None
    for row in counted:
        expected = (
            None if previous is None else previous + row["paid_in_cents"] - row["withdrawn_cents"]
        )
        if expected is not None and row["printed_balance_cents"] != expected:
            breaks.append(row["row_no"])
        previous = row["printed_balance_cents"]
    assert sorted(breaks) == truth["balance_break_row_nos"]
    assert truth["reconciles"] == (not breaks)
    assert bool(tampered) == (not truth["reconciles"])

    # A Failed row lists an amount but leaves the balance where it was.
    previous_true = truth["opening_balance_cents"]
    for row in rows:
        if not row["counts_toward_balance"]:
            assert row["status"] == "Failed"
            assert "not_completed" in row["flags"]
            assert row["true_balance_cents"] == previous_true
        else:
            previous_true = row["true_balance_cents"]

    # The page-1 SUMMARY is the total of the Completed rows, by type.
    by_type: dict[str, list[int]] = {}
    for row in counted:
        totals = by_type.setdefault(row["kind"], [0, 0])
        totals[0] += row["paid_in_cents"]
        totals[1] += row["withdrawn_cents"]
    assert {
        item["type"]: [item["paid_in_cents"], item["withdrawn_cents"]] for item in truth["summary"]
    } == by_type
    assert truth["summary_total_paid_in_cents"] == paid_in
    assert truth["summary_total_withdrawn_cents"] == withdrawn


@pytest.mark.parametrize("statement_id", MPESA_IDS)
def test_mpesa_rows_are_in_the_stated_print_order_with_correct_times(
    statements: Path, statement_id: str
):
    truth = truth_of(statements, statement_id)
    rows = truth["rows"]
    count = len(rows)
    assert [row["row_no"] for row in rows] == list(range(1, count + 1))
    expected_seq = list(range(1, count + 1))
    if truth["print_order"] == "newest_first":
        expected_seq.reverse()
    assert [row["seq"] for row in rows] == expected_seq

    chronological = sorted(rows, key=lambda row: row["seq"])
    stamps = [datetime.fromisoformat(row["completed_at_local"]) for row in chronological]
    assert stamps == sorted(stamps)
    for row, stamp in zip(chronological, stamps, strict=True):
        utc = datetime.fromisoformat(row["completed_at_utc"].removesuffix("Z"))
        assert utc == stamp - NAIROBI_OFFSET

    for row in rows:
        assert (row["paid_in_cents"] > 0) != (row["withdrawn_cents"] > 0), "one side only"
        if row["charge_for_row_no"] is not None:
            parent = rows[row["charge_for_row_no"] - 1]
            assert parent["row_no"] == row["charge_for_row_no"]
            assert parent["receipt_no"] == row["receipt_no"], "a charge shares its receipt number"
            assert parent["seq"] == row["seq"] - 1


# ---------------------------------------------------------------- bank ground truth


def balance_cents_from_text(text: str) -> int:
    """Own reader for printed bank balances: '1,200.00 Dr' is -120000, '5.50 Cr' is 550."""
    number, _, suffix = text.partition(" ")
    cents = int(Decimal(number.replace(",", "")) * 100)
    return -cents if suffix == "Dr" else cents


@pytest.mark.parametrize("statement_id", BANK_IDS)
def test_bank_ground_truth_reconciles_by_independent_arithmetic(
    statements: Path, statement_id: str
):
    truth = truth_of(statements, statement_id)
    rows = truth["rows"]
    assert [row["row_no"] for row in rows] == list(range(1, len(rows) + 1))

    debits = sum(row["debit_cents"] for row in rows)
    credits = sum(row["credit_cents"] for row in rows)
    assert truth["total_debits_cents"] == debits
    assert truth["total_credits_cents"] == credits
    assert truth["opening_balance_cents"] + credits - debits == truth["closing_balance_cents"]

    balance = truth["opening_balance_cents"]
    for row in rows:
        assert (row["debit_cents"] > 0) != (row["credit_cents"] > 0), "one side only"
        balance += row["credit_cents"] - row["debit_cents"]
        assert row["true_balance_cents"] == balance
        assert balance_cents_from_text(row["printed_balance_text"]) == row["printed_balance_cents"]
        assert row["value_date"] >= row["date"]
    assert [row["date"] for row in rows] == sorted(row["date"] for row in rows)
    assert balance_cents_from_text(truth["opening_balance_text"]) == truth["opening_balance_cents"]
    assert balance_cents_from_text(truth["closing_balance_text"]) == truth["closing_balance_cents"]

    breaks = []
    previous = truth["opening_balance_cents"]
    for row in rows:
        if row["printed_balance_cents"] != previous + row["credit_cents"] - row["debit_cents"]:
            breaks.append(row["row_no"])
        previous = row["printed_balance_cents"]
    assert breaks == truth["balance_break_row_nos"]
    assert truth["reconciles"] == (not breaks)

    style = truth["balance_style"]
    texts = [row["printed_balance_text"] for row in rows]
    if style == "plain":
        assert all(not text.endswith(("Cr", "Dr")) for text in texts)
    elif style == "cr":
        assert all(text.endswith(" Cr") for text in texts)
    else:
        for row in rows:
            suffix = "Dr" if row["true_balance_cents"] < 0 else "Cr"
            assert (
                row["printed_balance_text"].endswith(f" {suffix}")
                or "tampered_balance" in row["flags"]
            )

    for row in rows:
        if row["charge_for_row_no"] is not None:
            assert rows[row["charge_for_row_no"] - 1]["reference"] == row["reference"]


# ---------------------------------------------------------------- the PDFs themselves


@pytest.mark.parametrize("statement_id", MPESA_IDS + BANK_IDS)
def test_pdf_is_protected_as_stated_and_says_it_is_synthetic_on_every_page(
    statements: Path, statement_id: str
):
    truth = truth_of(statements, statement_id)
    reader = PdfReader(BytesIO((statements / f"{statement_id}.pdf").read_bytes()))
    assert reader.is_encrypted == truth["encrypted"]
    if truth["encrypted"]:
        assert truth["wrong_password"] != truth["password"]
        assert reader.decrypt(truth["wrong_password"]) == PasswordType.NOT_DECRYPTED
        assert reader.decrypt(truth["password"]) != PasswordType.NOT_DECRYPTED
    else:
        assert truth["password"] is None

    pages = [page.extract_text() for page in reader.pages]
    assert len(pages) == truth["page_count"]
    for number, text in enumerate(pages, start=1):
        assert BANNER in text, f"page {number} lacks the SYNTHETIC banner"
        assert f"Page {number} of {len(pages)}" in text
        assert not BRAND_WORDS.search(text), "no bank or mobile-money brand may appear"


@pytest.mark.parametrize("statement_id", MPESA_IDS)
def test_mpesa_pdf_shows_every_row_and_repeats_the_header_on_each_page(
    statements: Path, statement_id: str
):
    truth = truth_of(statements, statement_id)
    pages = read_pdf(statements, truth)
    everything = "\n".join(pages)
    for page in pages:
        assert "Receipt No." in page and "Completion Time" in page
    assert "SUMMARY" in pages[0] and "DETAILED STATEMENT" in pages[0]
    assert "SUMMARY" not in "".join(pages[1:])

    for row in truth["rows"]:
        assert row["receipt_no"] in everything
        assert row["completed_at_local"] in everything
        assert cents_text(row["printed_balance_cents"]) in everything
        for line in row["details_lines"]:
            assert line in everything
        if row["withdrawn_cents"]:
            plain = cents_text(row["withdrawn_cents"])
            if truth["withdrawn_style"] == "negative":
                assert f"-{plain}" in everything
            else:
                assert plain in everything
                assert f"-{plain}" not in everything


@pytest.mark.parametrize("statement_id", BANK_IDS)
def test_bank_pdf_shows_every_row_and_the_opening_and_closing_balances(
    statements: Path, statement_id: str
):
    truth = truth_of(statements, statement_id)
    pages = read_pdf(statements, truth)
    everything = "\n".join(pages)
    for page in pages:
        assert "Value date" in page and "Reference" in page
    assert "Balance brought forward" in everything and "Balance carried forward" in everything
    assert truth["opening_balance_text"] in everything
    assert truth["closing_balance_text"] in everything
    for row in truth["rows"]:
        assert row["reference"] in everything
        assert row["printed_balance_text"] in everything
        for line in row["description_lines"]:
            assert line in everything
    assert f"Total debits: {cents_text(truth['total_debits_cents'])}" in everything


# ---------------------------------------------------------------- layout guards


def test_header_cells_fit_their_columns_and_columns_fill_the_page():
    for header, widths in (
        (mpesa_module.HEADER, mpesa_module.WIDTHS),
        (bank_module.HEADER, bank_module.WIDTHS),
    ):
        assert abs(sum(widths) - TABLE_WIDTH) < 0.01
        for cell, width in zip(header, widths, strict=True):
            for line in cell.split("\n"):
                check_fits(line, width, bold=True)


# ---------------------------------------------------------------- property tests


@given(st.integers(min_value=-(10**13), max_value=10**13))
def test_format_cents_is_exact_and_round_trips(cents: int):
    text = format_cents(cents)
    assert re.fullmatch(r"-?\d{1,3}(,\d{3})*\.\d\d", text)
    assert int(Decimal(text.replace(",", "")) * 100) == cents
    assert text == cents_text(cents)


@given(st.integers(min_value=0, max_value=10**9), st.integers(min_value=0, max_value=99))
def test_kes_builds_cents_without_floats(whole: int, cents: int):
    assert kes(whole, cents) == whole * 100 + cents
    assert isinstance(kes(whole, cents), int)


@given(st.text(alphabet="abcXYZ019-_ ", max_size=20), st.integers(1, 50), st.integers(0, 500))
def test_rng_is_repeatable_and_stays_in_range(key: str, high: int, low: int):
    first, second = Rng(key, 1), Rng(key, 1)
    numbers = [first.between(low, low + high) for _ in range(20)]
    assert numbers == [second.between(low, low + high) for _ in range(20)]
    assert all(low <= number <= low + high for number in numbers)


@given(
    st.lists(
        st.text(alphabet="ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.-", min_size=1, max_size=12),
        min_size=1,
        max_size=30,
    )
)
def test_wrapping_keeps_every_word_and_every_line_fits(words: list[str]):
    text = " ".join(words)
    lines = wrap_text(text, 136)
    assert " ".join(lines) == text
    for line in lines:
        check_fits(line, 136)


deltas = st.lists(
    st.tuples(st.integers(min_value=0, max_value=10**8), st.integers(min_value=0, max_value=10**8)),
    min_size=2,
    max_size=40,
)


@given(deltas, st.integers(min_value=10**10, max_value=10**11), st.data())
@settings(max_examples=100)
def test_a_changed_balance_breaks_exactly_that_row_and_the_next(
    pairs: list[tuple[int, int]], opening: int, data: st.DataObject
):
    # Rows as the bank generator builds them: balance = previous balance + credit - debit.
    rows = []
    balance = opening
    for number, (credit, debit) in enumerate(pairs, start=1):
        balance += credit - debit
        rows.append(
            bank_module.Row(
                number=number,
                day=datetime(2025, 1, 1).date(),
                value_day=datetime(2025, 1, 1).date(),
                description="X",
                reference=f"R{number}",
                debit=debit,
                credit=credit,
                balance=balance,
                printed_balance=balance,
            )
        )
    assert bank_module._balance_breaks(opening, rows) == []

    victim = data.draw(st.integers(min_value=0, max_value=len(rows) - 1))
    offset = data.draw(st.integers(min_value=1, max_value=10**6))
    rows[victim].printed_balance += offset
    expected = [victim + 1] + ([victim + 2] if victim + 1 < len(rows) else [])
    assert bank_module._balance_breaks(opening, rows) == expected
