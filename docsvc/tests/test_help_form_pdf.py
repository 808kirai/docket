"""The working-copy PDF for a complaint record (help_form_pdf.py).

Done when: every value the person typed appears in the PDF as text, in form order; markup typed
into a field is shown as text, not interpreted; money is shown from integer cents; a record with
an unknown field or an oversized value is refused; and only a caller with the secret gets a PDF.
"""

import io
import json

import pytest
from fastapi.testclient import TestClient
from pypdf import PdfReader

import main
from main import app
from parsers.errors import DocsvcError
from parsers.help_form_pdf import MAX_FIELDS, MAX_VALUE_CHARS, PdfInputInvalid, render_help_form

SECRET = "test-shared-secret-value"


def _text(pdf: bytes) -> str:
    return "".join(page.extract_text() or "" for page in PdfReader(io.BytesIO(pdf)).pages)


def test_renders_a_pdf_with_the_typed_values() -> None:
    pdf = render_help_form({"s1_1a_surname": "Achieng", "s5_email": "achieng@example.test"})
    assert pdf.startswith(b"%PDF-")
    text = _text(pdf)
    assert "Achieng" in text
    assert "achieng@example.test" in text


def test_says_it_is_not_the_official_form() -> None:
    text = _text(render_help_form({}))
    assert "not the Advocates Complaints Commission's official Help Form" in text


def test_markup_typed_into_a_field_is_shown_as_text() -> None:
    typed = "<b>Bold</b> & <font size='40'>big</font>"
    text = _text(render_help_form({"s22_complaint": typed}))
    assert "<b>Bold</b>" in text
    assert "<font size='40'>" in text


def test_money_is_shown_from_integer_cents() -> None:
    text = _text(render_help_form({"s11h_i_amount_paid": 4500005}))
    assert "45,000.05" in text


def test_yes_no_and_unknown_are_shown_as_typed() -> None:
    text = _text(render_help_form({"s6_on_behalf": True, "s11i_court_case_for_fees": "unknown"}))
    assert "Yes" in text
    assert "unknown" in text


def test_sections_follow_the_form_order() -> None:
    text = _text(render_help_form({}))
    order = ["1. Personal details", "2. The advocate", "Declaration"]
    positions = [text.index(s) for s in order]
    assert positions == sorted(positions)


@pytest.mark.parametrize(
    "fields",
    [
        {"not_a_field": "x"},
        {"s1_1a_surname": "x" * (MAX_VALUE_CHARS + 1)},
        {f"app_x{i}": "x" for i in range(MAX_FIELDS + 1)},
        {"s1_1a_surname": ["a"]},
        {"s1_1a_surname": None},
    ],
)
def test_a_bad_record_is_refused(fields: dict) -> None:
    with pytest.raises(PdfInputInvalid):
        render_help_form(fields)


def test_a_value_the_layout_cannot_fit_is_refused(monkeypatch: pytest.MonkeyPatch) -> None:
    # The length cap normally stops this first; lift it to reach the layout failure itself.
    import parsers.help_form_pdf as module
    monkeypatch.setattr(module, "MAX_VALUE_CHARS", 5000)
    with pytest.raises(PdfInputInvalid):
        render_help_form({"s22_complaint": "W" * 2000})


def test_refused_record_is_a_docsvc_error_with_a_stable_code() -> None:
    assert issubclass(PdfInputInvalid, DocsvcError)
    assert PdfInputInvalid.code == "invalid_form"


@pytest.fixture
def client(monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.setenv("DOCSVC_SHARED_SECRET", SECRET)
    return TestClient(app)


def test_endpoint_needs_the_secret(client: TestClient) -> None:
    body = json.dumps({"s1_1a_surname": "Achieng"})
    assert client.post("/help-form/pdf", content=body).status_code == 401
    wrong = client.post("/help-form/pdf", content=body, headers={"X-Docsvc-Secret": "nope"})
    assert wrong.status_code == 401


def test_endpoint_returns_a_pdf_with_the_secret(client: TestClient) -> None:
    body = json.dumps({"s1_1a_surname": "Achieng"})
    res = client.post("/help-form/pdf", content=body, headers={"X-Docsvc-Secret": SECRET})
    assert res.status_code == 200
    assert res.headers["content-type"] == "application/pdf"
    assert res.headers["cache-control"] == "no-store"
    assert res.content.startswith(b"%PDF-")


def test_endpoint_refuses_a_record_that_is_not_an_object(client: TestClient) -> None:
    res = client.post("/help-form/pdf", content="[1, 2]", headers={"X-Docsvc-Secret": SECRET})
    assert res.status_code == 422
    assert res.json()["error"]["code"] == "invalid_form"


def test_endpoint_refuses_text_that_is_not_json(client: TestClient) -> None:
    res = client.post("/help-form/pdf", content="{not json", headers={"X-Docsvc-Secret": SECRET})
    assert res.status_code == 422
    assert "not json" not in res.text


def test_the_error_does_not_echo_typed_values(client: TestClient) -> None:
    res = client.post(
        "/help-form/pdf",
        content=json.dumps({"s1_1a_surname": "Achieng", "bogus": "SECRETVALUE"}),
        headers={"X-Docsvc-Secret": SECRET},
    )
    assert res.status_code == 422
    assert "SECRETVALUE" not in res.text


def test_module_imports_the_renderer() -> None:
    assert main.help_form_pdf is not None
