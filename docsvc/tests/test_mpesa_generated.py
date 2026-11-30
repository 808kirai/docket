"""The 40 generated M-Pesa statements, checked against the generator's ground-truth JSON.

This is WP3's "done when": 40 synthetic statements parse with balances reconciled, and a bad
password gives a clear error. Written from eval/generators/README.md (the ground-truth format),
not from the generator's code. The statements are built into a temp folder from the fixed seed,
so no PDF is committed.
"""

from __future__ import annotations

import json
from datetime import date, datetime
from pathlib import Path

import pytest

from generators import generate_all
from parsers.common import ParseResult
from parsers.errors import PasswordNeeded, WrongPassword
from parsers.mpesa import parse_mpesa_pdf

IDS = [f"mpesa-{n:03d}" for n in range(1, 41)]
TAMPERED = {"mpesa-006", "mpesa-023"}  # the README: these print one wrong balance


@pytest.fixture(scope="module")
def folder(tmp_path_factory: pytest.TempPathFactory) -> Path:
    out = tmp_path_factory.mktemp("statements")
    generate_all(out)
    return out


@pytest.fixture(scope="module")
def corpus(folder: Path) -> dict[str, tuple[dict, ParseResult]]:
    """Every statement parsed once: its ground truth and what the parser made of it."""
    parsed = {}
    for statement_id in IDS:
        truth = json.loads((folder / f"{statement_id}.json").read_text(encoding="utf-8"))
        pdf = (folder / f"{statement_id}.pdf").read_bytes()
        parsed[statement_id] = (truth, parse_mpesa_pdf(pdf, truth["password"]))
    return parsed


def utc(text: str) -> datetime:
    return datetime.fromisoformat(text)  # '2026-01-21T21:28:18Z'


def as_tuple(row) -> tuple:
    """The fields the ground truth states, from a parsed row."""
    return (
        row.row_no,
        row.receipt_no,
        row.completed_at,
        row.occurred_on,
        row.details,
        row.status,
        row.paid_in_cents,
        row.withdrawn_cents,
        row.balance_cents,
    )


def truth_tuple(row: dict) -> tuple:
    return (
        row["row_no"],
        row["receipt_no"],
        utc(row["completed_at_utc"]),
        date.fromisoformat(row["completed_at_local"][:10]),  # the Nairobi calendar date
        row["details"],
        row["status"],
        row["paid_in_cents"],
        row["withdrawn_cents"],
        row["printed_balance_cents"],  # what the PDF shows, tampered or not
    )


def test_there_are_forty_mpesa_statements(folder: Path) -> None:
    on_disk = sorted(path.stem for path in folder.glob("mpesa-*.pdf"))
    assert on_disk == IDS


@pytest.mark.parametrize("statement_id", IDS)
def test_every_row_is_read_exactly(
    corpus: dict[str, tuple[dict, ParseResult]], statement_id: str
) -> None:
    truth, result = corpus[statement_id]

    completed = [row for row in truth["rows"] if row["status"] == "Completed"]
    not_completed = [row for row in truth["rows"] if row["status"] != "Completed"]

    assert [as_tuple(row) for row in result.rows] == [truth_tuple(row) for row in completed]
    assert [as_tuple(row) for row in result.skipped_rows] == [
        truth_tuple(row) for row in not_completed
    ]


@pytest.mark.parametrize("statement_id", IDS)
def test_balances_reconcile_unless_the_statement_was_tampered_with(
    corpus: dict[str, tuple[dict, ParseResult]], statement_id: str
) -> None:
    truth, result = corpus[statement_id]
    breaks = truth["balance_break_row_nos"]

    assert result.reconciled is truth["reconciles"]
    assert result.reconciled is (statement_id not in TAMPERED)
    # The first row whose balance does not follow, as printed: the tampered row or the one after.
    assert result.first_mismatch_row_no == (min(breaks) if breaks else None)
    assert result.broken_row_nos == sorted(breaks)  # every broken link, as the truth lists them
    assert result.order == truth["print_order"]


@pytest.mark.parametrize("statement_id", IDS)
def test_the_statements_own_totals_agree_with_the_rows(
    corpus: dict[str, tuple[dict, ParseResult]], statement_id: str
) -> None:
    truth, result = corpus[statement_id]
    completed = [row for row in truth["rows"] if row["status"] == "Completed"]

    assert result.totals_match is True
    assert sum(row.paid_in_cents for row in result.rows) == truth["summary_total_paid_in_cents"]
    assert sum(row.withdrawn_cents for row in result.rows) == truth["summary_total_withdrawn_cents"]
    # ...and the ground truth's own rows say the same, so this is not the parser grading itself.
    assert sum(row["paid_in_cents"] for row in completed) == truth["summary_total_paid_in_cents"]


def test_exactly_the_two_tampered_statements_are_flagged(
    corpus: dict[str, tuple[dict, ParseResult]],
) -> None:
    flagged = {sid for sid, (_, result) in corpus.items() if not result.reconciled}

    assert flagged == TAMPERED


def test_the_corpus_really_has_failed_rows_and_both_print_orders(
    corpus: dict[str, tuple[dict, ParseResult]],
) -> None:
    # Guards against the exact-match tests above passing because the awkward cases went missing.
    assert sum(len(result.skipped_rows) for _, result in corpus.values()) >= 10
    assert {result.order for _, result in corpus.values()} == {"oldest_first", "newest_first"}
    assert sum(len(result.rows) for _, result in corpus.values()) >= 1000


@pytest.mark.parametrize("statement_id", IDS)
def test_a_wrong_password_is_refused_and_no_password_asks_for_one(
    folder: Path, corpus: dict[str, tuple[dict, ParseResult]], statement_id: str
) -> None:
    truth, _ = corpus[statement_id]
    pdf = (folder / f"{statement_id}.pdf").read_bytes()

    with pytest.raises(WrongPassword):
        parse_mpesa_pdf(pdf, truth["wrong_password"])
    with pytest.raises(PasswordNeeded):
        parse_mpesa_pdf(pdf, None)
    with pytest.raises(PasswordNeeded):
        parse_mpesa_pdf(pdf, "")
