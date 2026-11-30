"""Open an uploaded PDF safely: size and page limits, decrypt with the user's password.

The upload is untrusted. These limits are checked before any text is extracted, and are named
constants here (they are service limits, not app settings and not legal rules).
"""

from __future__ import annotations

import io
import logging
import warnings

import pikepdf

from parsers.errors import FileTooLarge, NotAPdf, PasswordNeeded, TooManyPages, WrongPassword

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
