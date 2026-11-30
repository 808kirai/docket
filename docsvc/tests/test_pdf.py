"""Opening an uploaded PDF: passwords, junk files, and the size and page limits."""

from __future__ import annotations

import io
import secrets

import pikepdf
import pytest
from golden import PASSWORD, PRINTED
from pdfmaker import blank_pdf, build_statement_pdf, encrypt

from parsers.errors import (
    FileTooLarge,
    NotAPdf,
    PasswordNeeded,
    TooManyPages,
    WrongPassword,
)
from parsers.pdf import MAX_PAGES, MAX_UPLOAD_BYTES, decrypt_pdf


@pytest.fixture(scope="module")
def plain() -> bytes:
    return build_statement_pdf(PRINTED)


@pytest.mark.parametrize("revision", [4, 6], ids=["AES-128", "AES-256"])
def test_the_right_password_gives_a_pdf_with_no_password(plain: bytes, revision: int) -> None:
    protected = encrypt(plain, PASSWORD, r=revision)
    assert pikepdf.open(io.BytesIO(protected), password=PASSWORD).is_encrypted

    opened = decrypt_pdf(protected, PASSWORD)

    assert not pikepdf.open(io.BytesIO(opened)).is_encrypted


@pytest.mark.parametrize("revision", [4, 6], ids=["AES-128", "AES-256"])
def test_a_wrong_password_is_wrong_password(plain: bytes, revision: int) -> None:
    protected = encrypt(plain, PASSWORD, r=revision)
    with pytest.raises(WrongPassword) as info:
        decrypt_pdf(protected, "000000")
    assert info.value.code == "wrong_password"
    assert info.value.http_status == 422


@pytest.mark.parametrize("given", [None, ""])
def test_no_password_for_a_protected_file_asks_for_one(plain: bytes, given: str | None) -> None:
    protected = encrypt(plain, PASSWORD)
    with pytest.raises(PasswordNeeded) as info:
        decrypt_pdf(protected, given)
    assert info.value.code == "password_needed"


def test_the_password_never_appears_in_an_error(plain: bytes) -> None:
    secret = secrets.token_hex(8)  # made fresh each run, so no password sits in the source
    with pytest.raises(WrongPassword) as info:
        decrypt_pdf(encrypt(plain, PASSWORD), secret)
    assert secret not in str(info.value)
    assert secret not in repr(info.value)
    assert info.value.__cause__ is None


def test_a_file_with_no_user_password_opens_without_one(plain: bytes) -> None:
    only_owner_locked = encrypt(plain, "", owner="owner-only")
    assert decrypt_pdf(only_owner_locked, None).startswith(b"%PDF")


def test_a_password_for_a_file_that_is_not_protected_is_harmless(plain: bytes) -> None:
    assert decrypt_pdf(plain, "anything").startswith(b"%PDF")


@pytest.mark.parametrize(
    "junk",
    [b"", b"hello", b"<html>not a pdf</html>", b"%PDF-1.7\nthis is cut short"],
    ids=["empty", "text", "html", "truncated"],
)
def test_a_file_that_is_not_a_pdf_is_not_a_pdf(junk: bytes) -> None:
    with pytest.raises(NotAPdf) as info:
        decrypt_pdf(junk, None)
    assert info.value.code == "not_a_pdf"


def test_a_file_over_the_size_limit_is_refused_before_it_is_opened() -> None:
    with pytest.raises(FileTooLarge) as info:
        decrypt_pdf(b"\0" * (MAX_UPLOAD_BYTES + 1), None)
    assert info.value.http_status == 413


def test_a_file_at_the_size_limit_is_not_refused_for_its_size() -> None:
    with pytest.raises(NotAPdf):  # it is junk, but not "too large"
        decrypt_pdf(b"\0" * MAX_UPLOAD_BYTES, None)


def test_page_limit_is_200() -> None:
    assert MAX_PAGES == 200
    assert decrypt_pdf(blank_pdf(MAX_PAGES), None).startswith(b"%PDF")
    with pytest.raises(TooManyPages) as info:
        decrypt_pdf(blank_pdf(MAX_PAGES + 1), None)
    assert info.value.code == "too_many_pages"
