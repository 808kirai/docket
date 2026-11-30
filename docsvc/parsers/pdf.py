"""Open an uploaded PDF safely: size and page limits, decrypt with the user's password.

The upload is untrusted. These limits are checked before any text is extracted, and are named
constants here (they are service limits, not app settings and not legal rules).
"""

from __future__ import annotations

import io
import logging
import warnings
from collections.abc import Callable

import pdfplumber
import pdfplumber.page
import pikepdf

from parsers.errors import (
    DocsvcError,
    FileTooLarge,
    NotAPdf,
    PasswordNeeded,
    TooManyPages,
    WrongPassword,
)

logger = logging.getLogger(__name__)

MAX_UPLOAD_BYTES = 10 * 1024 * 1024
MAX_PAGES = 200

# A person may type a password for a file that turns out to need none. That is fine, not news.
warnings.filterwarnings("ignore", message="A password was provided", category=UserWarning)

# pdfminer writes the PDF's text to its DEBUG log. Keep statement content out of any log, even
# when someone turns debug logging on for the rest of the service.
for _noisy in ("pdfminer", "pdfplumber", "PIL"):
    logging.getLogger(_noisy).setLevel(logging.WARNING)


def decrypt_pdf(data: bytes, password: str | None) -> bytes:
    """Return the PDF with its password removed, ready for text extraction.

    The password is an opaque string the user typed. It is used here only and never logged, put in
    an error, or returned. A PDF with no user password opens without one.
    """
    if len(data) > MAX_UPLOAD_BYTES:
        raise FileTooLarge
    try:
        pdf = pikepdf.open(io.BytesIO(data), password=password or "")
    except pikepdf.PasswordError:
        raise (WrongPassword if password else PasswordNeeded) from None
    except pikepdf.PdfError:
        raise NotAPdf from None
    with pdf:
        if len(pdf.pages) > MAX_PAGES:
            raise TooManyPages
        out = io.BytesIO()
        pdf.save(out, encryption=False)
        return out.getvalue()


def read_pages[T](pdf_bytes: bytes, read_page: Callable[[pdfplumber.page.Page], T]) -> list[T]:
    """Run `read_page` on every page of an already-decrypted PDF and return the results.

    pikepdf accepted the file in decrypt_pdf, but the text library can still fail on a damaged
    page: pdfminer's own errors, or a plain TypeError from a page attribute that is not what the
    PDF promised. That will not change on a retry, so any failure of the library while reading
    is NotAPdf, not an internal error. Only the exception's class is logged, never its message,
    because that may quote the statement.

    `read_page` must be library calls only (extract_words, extract_tables, chars), and a parser
    does its own work on what comes back. A bug in a parser is then still an internal error, and
    is not hidden here.
    """
    try:
        with pdfplumber.open(io.BytesIO(pdf_bytes)) as pdf:
            return [read_page(page) for page in pdf.pages]
    except DocsvcError:
        raise
    except Exception as exc:
        logger.warning("the PDF library could not read a page: %s", type(exc).__name__)
        raise NotAPdf from None
