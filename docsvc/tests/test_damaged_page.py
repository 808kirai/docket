"""A PDF that opens, but whose page the text library cannot set up, is not an internal error.

pikepdf accepts the file, so the upload passes the first checks. pdfplumber then fails on the page
with a plain TypeError (not one of pdfminer's own errors). That will never work on a retry, so the
person must be told the file cannot be read, and the same for both parsers. A fuzz run on a
generated bank statement found it: one damaged byte in the page's rotation value.
"""

import io
from collections.abc import Callable

import pikepdf
import pytest
from pdfmaker import text_pdf

from parsers.bank import parse_bank_pdf
from parsers.common import ParseResult
from parsers.errors import NotAPdf
from parsers.mpesa import parse_mpesa_pdf


def rotation_is_text_pdf() -> bytes:
    """A one-page PDF whose /Rotate is a string, not a number."""
    out = io.BytesIO()
    with pikepdf.open(io.BytesIO(text_pdf(["Dear Sir,"]))) as pdf:
        pdf.pages[0].Rotate = pikepdf.String("ninety")
        pdf.save(out)
    return out.getvalue()


@pytest.mark.parametrize("parse", [parse_mpesa_pdf, parse_bank_pdf], ids=["mpesa", "bank"])
def test_a_page_the_text_library_cannot_set_up_is_not_a_pdf_we_can_read(
    parse: Callable[[bytes, str | None], ParseResult],
) -> None:
    with pytest.raises(NotAPdf):
        parse(rotation_is_text_pdf(), None)
