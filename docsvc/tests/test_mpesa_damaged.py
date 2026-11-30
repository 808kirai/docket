"""A damaged upload is an upload we can name, never an unexplained internal error.

An `internal_error` tells the person "try again", which is wrong for a file that will never open.
Whatever happens to the bytes, the parser must either return rows or raise a DocsvcError whose
code the person can act on.
"""

from __future__ import annotations

from golden import PRINTED
from hypothesis import given, settings
from hypothesis import strategies as st
from pdfmaker import build_statement_pdf

from parsers.errors import DocsvcError
from parsers.mpesa import parse_mpesa_pdf

GOOD = build_statement_pdf(PRINTED, summary=("855,000.00", "320,105.00"))


@given(
    flips=st.lists(
        st.tuples(st.integers(0, len(GOOD) - 1), st.integers(0, 255)), min_size=1, max_size=40
    ),
    cut=st.one_of(st.none(), st.integers(0, len(GOOD))),
)
@settings(max_examples=150)
def test_damaged_bytes_give_rows_or_a_named_error(
    flips: list[tuple[int, int]], cut: int | None
) -> None:
    damaged = bytearray(GOOD)
    for at, value in flips:
        damaged[at] = value
    if cut is not None:
        damaged = damaged[:cut]

    try:
        parse_mpesa_pdf(bytes(damaged), None)
    except DocsvcError:
        pass  # a code the person can act on
