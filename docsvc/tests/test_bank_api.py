"""POST /parse/bank and POST /manual/rows: who may call them, what they return and never leak.

The upload guards (size, chunked bodies, secret comparison) are shared with /parse/mpesa through
one helper and are tested in test_api.py. This file covers what is different for bank statements
and for manual entry.
"""

from __future__ import annotations

import logging
import secrets
from typing import Any

import pytest
from fastapi.testclient import TestClient
from golden_bank import GOLDEN_MANUAL_ENTRIES, GOLDEN_ROWS

import main
from generators import DEFAULT_SEED
from generators.bank import build_bank
from generators.mpesa import build_mpesa
from main import MAX_MANUAL_BODY_BYTES, app
from parsers.bank import parse_bank_pdf
from parsers.common import ParseResult
from parsers.manual import MAX_MANUAL_ENTRIES, ManualResult
from parsers.pdf import MAX_UPLOAD_BYTES
from parsers.runner import run_isolated

SECRET = "test-shared-secret-value"


@pytest.fixture(autouse=True)
def parse_in_this_process(monkeypatch: pytest.MonkeyPatch, request: pytest.FixtureRequest) -> None:
    """Starting a child process takes a second or two, so most tests parse in this process."""
    if request.node.get_closest_marker("real_process"):
        return

    def direct(kind: str, data: bytes, password: str | None) -> ParseResult:
        assert kind == "bank"
        return parse_bank_pdf(data, password)

    monkeypatch.setattr(main, "run_isolated", direct)


@pytest.fixture
def client(monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.setenv("DOCSVC_SHARED_SECRET", SECRET)
    return TestClient(app)


@pytest.fixture(scope="module")
def golden() -> tuple[bytes, str]:
    pdf, truth = build_bank(DEFAULT_SEED, 0)
    return pdf.data, truth["password"]


def post_pdf(
    client: TestClient,
    pdf: bytes | None,
    *,
    password: str | None = None,
    secret: str | None = SECRET,
):
    files = {"file": ("statement.pdf", pdf, "application/pdf")} if pdf is not None else None
    data = {"password": password} if password is not None else None
    headers = {"X-Docsvc-Secret": secret} if secret is not None else {}
    return client.post("/parse/bank", files=files, data=data, headers=headers)


def post_manual(client: TestClient, body: Any, *, secret: str | None = SECRET):
    headers = {"X-Docsvc-Secret": secret} if secret is not None else {}
    return client.post("/manual/rows", json=body, headers=headers)


# ---- who may call them --------------------------------------------------------------------------


@pytest.mark.parametrize("secret", [None, "", "wrong", SECRET + "x"])
def test_a_missing_or_wrong_secret_is_refused_on_both_routes(
    client: TestClient, golden: tuple[bytes, str], secret: str | None
) -> None:
    for response in (
        post_pdf(client, golden[0], password=golden[1], secret=secret),
        post_manual(client, {"entries": GOLDEN_MANUAL_ENTRIES}, secret=secret),
    ):
        assert response.status_code == 401
        assert response.json() == {"error": {"code": "unauthorized"}}


def test_without_a_secret_set_on_the_server_nothing_is_allowed(
    monkeypatch: pytest.MonkeyPatch, golden: tuple[bytes, str]
) -> None:
    monkeypatch.delenv("DOCSVC_SHARED_SECRET", raising=False)
    plain = TestClient(app)
    assert post_pdf(plain, golden[0], secret="").status_code == 503
    assert post_manual(plain, {"entries": GOLDEN_MANUAL_ENTRIES}, secret="").status_code == 503


# ---- /parse/bank --------------------------------------------------------------------------------


def test_a_bank_statement_returns_the_hand_typed_rows(
    client: TestClient, golden: tuple[bytes, str]
) -> None:
    response = post_pdf(client, golden[0], password=golden[1])

    assert response.status_code == 200
    result = ParseResult.model_validate(response.json())
    assert result.rows == GOLDEN_ROWS
    assert result.reconciled is True
    assert result.broken_row_nos == []
    assert result.totals_match is True
    first = response.json()["rows"][0]
    assert first["occurred_on"] == "2026-07-28"
    assert first["completed_at"] is None
    assert first["status"] is None
    assert first["withdrawn_cents"] == 2_385_000


def test_a_wrong_password_is_a_clear_error_with_nothing_else_in_it(
    client: TestClient, golden: tuple[bytes, str]
) -> None:
    response = post_pdf(client, golden[0], password="not-the-password")
    assert response.status_code == 422
    assert response.json() == {"error": {"code": "wrong_password"}}


def test_no_password_for_a_protected_file_asks_for_one(
    client: TestClient, golden: tuple[bytes, str]
) -> None:
    response = post_pdf(client, golden[0])
    assert response.status_code == 422
    assert response.json() == {"error": {"code": "password_needed"}}


def test_an_mpesa_statement_is_not_read_as_a_bank_statement(client: TestClient) -> None:
    pdf, truth = build_mpesa(DEFAULT_SEED, 0)
    response = post_pdf(client, pdf.data, password=truth["password"])
    assert response.status_code == 422
    assert response.json() == {"error": {"code": "layout_not_recognised"}}


def test_a_file_that_is_not_a_pdf(client: TestClient) -> None:
    response = post_pdf(client, b"not a pdf at all")
    assert response.status_code == 422
    assert response.json() == {"error": {"code": "not_a_pdf"}}


def test_no_file_in_the_form(client: TestClient) -> None:
    response = post_pdf(client, None)
    assert response.status_code == 422
    assert response.json() == {"error": {"code": "not_a_pdf"}}


def test_an_upload_over_the_limit_is_refused(client: TestClient) -> None:
    response = post_pdf(client, b"\0" * (MAX_UPLOAD_BYTES + 100_000))
    assert response.status_code == 413
    assert response.json() == {"error": {"code": "file_too_large"}}


def test_nothing_about_a_bank_upload_reaches_the_logs(
    client: TestClient, golden: tuple[bytes, str], caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    post_pdf(client, golden[0], password=golden[1])
    post_pdf(client, golden[0], password="a-password-nobody-should-see")
    for text in (golden[1], "a-password-nobody-should-see", "SYS1402140FZ", "NIKEMBI CHIBE"):
        assert text not in caplog.text


@pytest.mark.real_process
def test_through_a_real_child_process_a_bank_statement_parses(
    golden: tuple[bytes, str],
) -> None:
    result = run_isolated("bank", golden[0], golden[1])
    assert result.rows == GOLDEN_ROWS
    assert result.reconciled is True


@pytest.mark.real_process
def test_through_a_real_child_process_a_wrong_password_is_still_wrong_password(
    golden: tuple[bytes, str],
) -> None:
    with pytest.raises(main.DocsvcError) as caught:
        run_isolated("bank", golden[0], "nope")
    assert caught.value.code == "wrong_password"


@pytest.mark.real_process
def test_through_a_real_child_process_a_layout_problem_keeps_its_row_number() -> None:
    pdf, truth = build_mpesa(DEFAULT_SEED, 0)
    with pytest.raises(main.DocsvcError) as caught:
        run_isolated("bank", pdf.data, truth["password"])
    assert caught.value.code == "layout_not_recognised"


# ---- /manual/rows -------------------------------------------------------------------------------


def test_manual_entries_return_the_same_rows_as_the_statement(client: TestClient) -> None:
    response = post_manual(client, {"entries": GOLDEN_MANUAL_ENTRIES})

    assert response.status_code == 200
    result = ManualResult.model_validate(response.json())
    assert result.rows == GOLDEN_ROWS
    assert result.reconciled is True
    assert result.first_mismatch_row_no is None
    assert result.checked_links == len(GOLDEN_ROWS) - 1


def test_manual_entries_without_balances_say_not_checked(client: TestClient) -> None:
    entries = [{"date": "02-Jan-2026", "description": "ONE", "debit": "5.00"},
               {"date": "03-Jan-2026", "description": "TWO", "credit": "9.00"}]  # fmt: skip
    body = post_manual(client, {"entries": entries}).json()
    assert body["reconciled"] is None
    assert body["checked_links"] == 0


def test_a_bad_row_comes_back_with_its_row_number_and_none_of_its_text(
    client: TestClient,
) -> None:
    entries = [
        {"date": "02-Jan-2026", "description": "FINE", "debit": "5.00"},
        {"date": "02-Jan-2026", "description": "FINE TOO", "debit": "5.00"},
        {"date": "31-Feb-2026", "description": "SECRET-NARRATIVE-4471", "debit": "5.00"},
    ]
    response = post_manual(client, {"entries": entries})
    assert response.status_code == 422
    assert response.json() == {"error": {"code": "invalid_entry", "row_no": 3}}
    assert "SECRET-NARRATIVE-4471" not in response.text


@pytest.mark.parametrize(
    "body",
    [
        {"entries": []},
        {},
        {"entries": "nope"},
        {"entries": [{"date": "02-Jan-2026", "description": "X"}] * (MAX_MANUAL_ENTRIES + 1)},
        {"entries": [{"date": "02-Jan-2026", "description": "X"}], "extra": 1},
        [],
    ],
)
def test_a_malformed_manual_request_is_our_error_not_a_stack_of_details(
    client: TestClient, body: Any
) -> None:
    response = post_manual(client, body)
    assert response.status_code == 422
    assert response.json() == {"error": {"code": "invalid_entry"}}


@pytest.mark.parametrize(
    "bad_entry",
    [
        {"date": "02-Jan-2026"},  # no description
        {"date": "02-Jan-2026", "description": "SECRET-NARRATIVE-4471", "surprise": "field"},
        {"date": "02-Jan-2026", "description": "SECRET-NARRATIVE-4471" + "X" * 300},
        {"date": 20260102, "description": "SECRET-NARRATIVE-4471"},  # a number, not text
        "SECRET-NARRATIVE-4471",  # not an entry at all
    ],
)
def test_a_malformed_entry_names_its_row_and_none_of_its_text(
    client: TestClient, bad_entry: Any
) -> None:
    fine = {"date": "02-Jan-2026", "description": "FINE", "debit": "5.00"}
    response = post_manual(client, {"entries": [fine, fine, bad_entry]})
    assert response.status_code == 422
    assert response.json() == {"error": {"code": "invalid_entry", "row_no": 3}}
    assert "SECRET-NARRATIVE-4471" not in response.text


def test_text_that_is_not_json_is_our_error_too(client: TestClient) -> None:
    response = client.post(
        "/manual/rows", content=b"{not json", headers={"X-Docsvc-Secret": SECRET}
    )
    assert response.status_code == 422
    assert response.json() == {"error": {"code": "invalid_entry"}}


def test_a_manual_body_over_the_limit_is_refused(client: TestClient) -> None:
    big = {"entries": [{"date": "02-Jan-2026", "description": "X" * (MAX_MANUAL_BODY_BYTES + 1)}]}
    response = post_manual(client, big)
    assert response.status_code == 413
    assert response.json() == {"error": {"code": "file_too_large"}}


def test_nothing_typed_by_hand_reaches_the_logs(
    client: TestClient, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    marker = "NARRATIVE-" + secrets.token_hex(6)
    post_manual(
        client, {"entries": [{"date": "02-Jan-2026", "description": marker, "debit": "5.00"}]}
    )
    post_manual(client, {"entries": [{"date": "bad", "description": marker}]})
    assert marker not in caplog.text
