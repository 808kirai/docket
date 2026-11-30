"""POST /parse/mpesa: who may call it, what it returns, and what it never leaks."""

from __future__ import annotations

import functools
import logging
import multiprocessing
import secrets
from collections.abc import Iterator

import fake_workers
import pytest
from fastapi.testclient import TestClient
from golden import PASSWORD, PRINTED, SUMMARY
from pdfmaker import build_statement_pdf, encrypt

import main
from main import MAX_BODY_BYTES, app
from parsers.mpesa import parse_mpesa_pdf
from parsers.pdf import MAX_UPLOAD_BYTES
from parsers.runner import run_isolated

SECRET = "test-shared-secret-value"


@pytest.fixture(autouse=True)
def parse_in_this_process(
    monkeypatch: pytest.MonkeyPatch, request: pytest.FixtureRequest
) -> None:
    """Starting a child process takes a second or two, so most tests parse in this process.
    The ones marked real_process use the real thing (test_runner.py covers it in depth)."""
    if request.node.get_closest_marker("real_process"):
        return

    def direct(kind: str, data: bytes, password: str | None):
        assert kind == "mpesa"
        return parse_mpesa_pdf(data, password)

    monkeypatch.setattr(main, "run_isolated", direct)


@pytest.fixture
def client(monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.setenv("DOCSVC_SHARED_SECRET", SECRET)
    return TestClient(app)


@pytest.fixture(scope="module")
def statement() -> bytes:
    return build_statement_pdf(PRINTED, summary=SUMMARY)


def post(
    client: TestClient,
    pdf: bytes | None,
    *,
    password: str | None = None,
    secret: str | None = SECRET,
    params: dict[str, str] | None = None,
):
    files = {"file": ("statement.pdf", pdf, "application/pdf")} if pdf is not None else None
    data = {"password": password} if password is not None else None
    headers = {"X-Docsvc-Secret": secret} if secret is not None else {}
    return client.post("/parse/mpesa", files=files, data=data, headers=headers, params=params)


# ---- who may call it ----------------------------------------------------------------------------


def test_health_needs_no_secret(client: TestClient) -> None:
    assert client.get("/health").json() == {"status": "ok"}


@pytest.mark.parametrize("secret", [None, "", "wrong", SECRET + "x", SECRET[:-1]])
def test_a_missing_or_wrong_secret_is_refused(
    client: TestClient, statement: bytes, secret: str | None
) -> None:
    response = post(client, statement, secret=secret)
    assert response.status_code == 401
    assert response.json() == {"error": {"code": "unauthorized"}}


def test_without_a_secret_set_on_the_server_nothing_is_allowed(
    monkeypatch: pytest.MonkeyPatch, statement: bytes
) -> None:
    monkeypatch.delenv("DOCSVC_SHARED_SECRET", raising=False)
    response = post(TestClient(app), statement, secret="")
    assert response.status_code == 503
    assert response.json() == {"error": {"code": "not_configured"}}


def test_the_secret_is_compared_in_constant_time(
    client: TestClient, statement: bytes, monkeypatch: pytest.MonkeyPatch
) -> None:
    calls: list[tuple[bytes, bytes]] = []
    real = main.hmac.compare_digest

    def spy(a: bytes, b: bytes) -> bool:
        calls.append((a, b))
        return real(a, b)

    monkeypatch.setattr(main.hmac, "compare_digest", spy)
    post(client, statement)
    assert calls == [(SECRET.encode(), SECRET.encode())]


# ---- what it returns ----------------------------------------------------------------------------


def test_a_good_statement_returns_rows_as_json(client: TestClient, statement: bytes) -> None:
    response = post(client, statement)

    assert response.status_code == 200
    body = response.json()
    assert body["order"] == "newest_first"
    assert body["reconciled"] is True
    assert body["first_mismatch_row_no"] is None
    assert body["broken_row_nos"] == []
    assert body["checked_links"] == 4
    assert body["totals_match"] is True
    assert [row["row_no"] for row in body["rows"]] == [1, 2, 4, 5, 6]
    assert [row["row_no"] for row in body["skipped_rows"]] == [3]
    assert body["rows"][0] == {
        "row_no": 1,
        "receipt_no": "SKC1J2H3G4",
        "occurred_on": "2024-03-07",
        "completed_at": "2024-03-06T21:15:30Z",
        "details": "Funds received from - 2547***404 PETER MAINA",
        "status": "Completed",
        "paid_in_cents": 500000,
        "withdrawn_cents": 0,
        "balance_cents": 54724550,
        "counterparty": "2547***404 PETER MAINA",
    }


def test_a_protected_statement_opens_with_the_password_in_the_form(
    client: TestClient, statement: bytes
) -> None:
    response = post(client, encrypt(statement, PASSWORD), password=PASSWORD)
    assert response.status_code == 200
    assert response.json()["reconciled"] is True


def test_a_wrong_password_is_a_clear_error_with_nothing_else_in_it(
    client: TestClient, statement: bytes
) -> None:
    response = post(client, encrypt(statement, PASSWORD), password="000000")
    assert response.status_code == 422
    assert response.json() == {"error": {"code": "wrong_password"}}


def test_no_password_for_a_protected_file_asks_for_one(
    client: TestClient, statement: bytes
) -> None:
    response = post(client, encrypt(statement, PASSWORD))
    assert response.status_code == 422
    assert response.json() == {"error": {"code": "password_needed"}}


def test_a_password_in_the_url_is_ignored(client: TestClient, statement: bytes) -> None:
    response = post(client, encrypt(statement, PASSWORD), params={"password": PASSWORD})
    assert response.json() == {"error": {"code": "password_needed"}}


def test_an_unreadable_row_comes_back_with_its_row_number(client: TestClient) -> None:
    bad = [{**row, "time": "7th March"} if i == 1 else row for i, row in enumerate(PRINTED)]
    response = post(client, build_statement_pdf(bad))
    assert response.status_code == 422
    assert response.json() == {"error": {"code": "layout_not_recognised", "row_no": 2}}


@pytest.mark.parametrize("junk", [b"hello", b""], ids=["text", "empty"])
def test_a_file_that_is_not_a_pdf(client: TestClient, junk: bytes) -> None:
    response = post(client, junk)
    assert response.status_code == 422
    assert response.json() == {"error": {"code": "not_a_pdf"}}


def test_no_file_in_the_form(client: TestClient) -> None:
    response = post(client, None, password="x")
    assert response.status_code == 422
    assert response.json() == {"error": {"code": "not_a_pdf"}}


def test_an_upload_over_the_limit_is_refused(client: TestClient) -> None:
    response = post(client, b"\0" * (MAX_UPLOAD_BYTES + 100_000))
    assert response.status_code == 413
    assert response.json() == {"error": {"code": "file_too_large"}}


# ---- what it never leaks ------------------------------------------------------------------------


def test_nothing_about_an_upload_reaches_the_logs(
    client: TestClient, statement: bytes, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    password = secrets.token_hex(8)  # made fresh each run, so no password sits in the source

    post(client, encrypt(statement, PASSWORD), password=password)
    post(client, encrypt(statement, PASSWORD), password=PASSWORD)

    assert password not in caplog.text
    assert PASSWORD not in caplog.text
    assert "PETER MAINA" not in caplog.text


def test_an_unexpected_failure_logs_only_its_type_and_returns_a_plain_error(
    client: TestClient,
    statement: bytes,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    def boom(kind: str, data: bytes, password: str | None) -> None:
        raise RuntimeError("row says PETER MAINA and the password is hunter2")

    monkeypatch.setattr(main, "run_isolated", boom)
    caplog.set_level(logging.DEBUG)

    response = post(client, statement, password="hunter2")

    assert response.status_code == 500
    assert response.json() == {"error": {"code": "internal_error"}}
    assert "RuntimeError" in caplog.text
    assert "PETER MAINA" not in caplog.text
    assert "hunter2" not in caplog.text


# ---- the body limit: the server counts the bytes itself -----------------------------------------


def multipart_body(pdf: bytes, password: str | None = None) -> tuple[bytes, str]:
    boundary = "docsvc-test-boundary"
    head = f"--{boundary}\r\n"
    parts = []
    if password is not None:
        parts.append(f'{head}Content-Disposition: form-data; name="password"\r\n\r\n{password}\r\n')
    parts.append(
        f'{head}Content-Disposition: form-data; name="file"; filename="s.pdf"\r\n'
        "Content-Type: application/pdf\r\n\r\n"
    )
    body = b"".join(part.encode() for part in parts) + pdf + f"\r\n--{boundary}--\r\n".encode()
    return body, f"multipart/form-data; boundary={boundary}"


def in_chunks(body: bytes, size: int = 64 * 1024) -> Iterator[bytes]:
    for start in range(0, len(body), size):
        yield body[start : start + size]


def post_chunked(client: TestClient, body: bytes, content_type: str):
    headers = {"X-Docsvc-Secret": SECRET, "Content-Type": content_type}
    return client.post("/parse/mpesa", content=in_chunks(body), headers=headers)


def test_a_chunked_upload_with_no_content_length_is_read_normally(
    client: TestClient, statement: bytes
) -> None:
    body, content_type = multipart_body(statement)

    response = post_chunked(client, body, content_type)

    assert "content-length" not in response.request.headers
    assert response.status_code == 200
    assert response.json()["reconciled"] is True


def test_a_chunked_upload_over_the_limit_is_stopped_with_no_content_length_to_go_on(
    client: TestClient,
) -> None:
    body, content_type = multipart_body(b"\0" * (MAX_BODY_BYTES + 1_000_000))

    response = post_chunked(client, body, content_type)

    assert "content-length" not in response.request.headers  # nothing to check up front
    assert response.status_code == 413
    assert response.json() == {"error": {"code": "file_too_large"}}


def test_a_content_length_that_lies_does_not_get_a_big_body_through(client: TestClient) -> None:
    body, content_type = multipart_body(b"\0" * (MAX_BODY_BYTES + 1_000_000))
    headers = {"X-Docsvc-Secret": SECRET, "Content-Type": content_type, "Content-Length": "1000"}

    response = client.post("/parse/mpesa", content=body, headers=headers)

    assert response.status_code == 413
    assert response.json() == {"error": {"code": "file_too_large"}}


def test_a_file_a_little_over_the_limit_but_inside_the_envelope_is_still_too_large(
    client: TestClient,
) -> None:
    response = post(client, b"\0" * (MAX_UPLOAD_BYTES + 10))

    assert response.status_code == 413
    assert response.json() == {"error": {"code": "file_too_large"}}


# ---- through a real child process ---------------------------------------------------------------


@pytest.mark.real_process
def test_through_a_real_child_process_a_statement_parses(
    client: TestClient, statement: bytes
) -> None:
    response = post(client, encrypt(statement, PASSWORD), password=PASSWORD)

    assert response.status_code == 200
    assert response.json()["reconciled"] is True
    assert multiprocessing.active_children() == []


@pytest.mark.real_process
def test_through_a_real_child_process_a_wrong_password_is_still_wrong_password(
    client: TestClient, statement: bytes
) -> None:
    response = post(client, encrypt(statement, PASSWORD), password="000000")

    assert response.status_code == 422
    assert response.json() == {"error": {"code": "wrong_password"}}


@pytest.mark.real_process
def test_a_parse_that_takes_too_long_comes_back_as_parse_timeout(
    client: TestClient, statement: bytes, monkeypatch: pytest.MonkeyPatch
) -> None:
    slow = functools.partial(run_isolated, timeout=1.0, worker=fake_workers.sleeps_forever)
    monkeypatch.setattr(main, "run_isolated", slow)

    response = post(client, statement)

    assert response.status_code == 422
    assert response.json() == {"error": {"code": "parse_timeout"}}
    assert multiprocessing.active_children() == []


@pytest.mark.real_process
def test_a_child_that_crashes_comes_back_as_internal_error(
    client: TestClient, statement: bytes, monkeypatch: pytest.MonkeyPatch
) -> None:
    broken = functools.partial(run_isolated, timeout=20.0, worker=fake_workers.crashes)
    monkeypatch.setattr(main, "run_isolated", broken)

    response = post(client, statement)

    assert response.status_code == 500
    assert response.json() == {"error": {"code": "internal_error"}}
    assert multiprocessing.active_children() == []
