"""Errors the document service reports.

Every error carries a stable code and an HTTP status, never user-facing text: the web app maps
each code to a message in en.json and sw.json (keys "statement.error.<code>"). Nothing here holds
the password, the file or any row, so an error is always safe to log and to return.
"""

from __future__ import annotations


class DocsvcError(Exception):
    code = "internal_error"
    http_status = 500

    def __init__(self, *, row_no: int | None = None) -> None:
        super().__init__(self.code)
        # The statement row the problem is about, when there is one. A position, not content.
        self.row_no = row_no


class PasswordNeeded(DocsvcError):
    code = "password_needed"
    http_status = 422


class WrongPassword(DocsvcError):
    code = "wrong_password"
    http_status = 422


class NotAPdf(DocsvcError):
    code = "not_a_pdf"
    http_status = 422


class FileTooLarge(DocsvcError):
    code = "file_too_large"
    http_status = 413


class TooManyPages(DocsvcError):
    code = "too_many_pages"
    http_status = 422


class NoTextLayer(DocsvcError):
    """The PDF has no text to read (a scan or a photo). Needs OCR or manual entry."""

    code = "no_text_layer"
    http_status = 422


class LayoutNotRecognised(DocsvcError):
    """There is text, but we could not read the transactions out of it."""

    code = "layout_not_recognised"
    http_status = 422


class ParseTimeout(DocsvcError):
    """Reading the file took longer than the limit, so the process was stopped."""

    code = "parse_timeout"
    http_status = 422


class InvalidEntry(DocsvcError):
    """A row typed by hand (manual entry) cannot be used: a bad date, amount or balance."""

    code = "invalid_entry"
    http_status = 422


class InvalidLedgerRow(DocsvcError):
    """A statement row cannot become a ledger row: both or neither amount, or a bad direction."""

    code = "invalid_ledger_row"
    http_status = 422


class Unauthorized(DocsvcError):
    code = "unauthorized"
    http_status = 401


class NotConfigured(DocsvcError):
    code = "not_configured"
    http_status = 503


# Codes a person can see in the web app: each needs an en.json and sw.json message.
USER_FACING_CODES: tuple[str, ...] = (
    PasswordNeeded.code,
    WrongPassword.code,
    NotAPdf.code,
    FileTooLarge.code,
    TooManyPages.code,
    NoTextLayer.code,
    LayoutNotRecognised.code,
    ParseTimeout.code,
    InvalidEntry.code,
    InvalidLedgerRow.code,
    DocsvcError.code,
)
