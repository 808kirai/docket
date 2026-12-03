"""The holdout set for the redactor: the generator makes it, and its spans match its texts."""

import json

from generators.redaction_holdout import KINDS, OUT, build_rows, check


def test_every_span_matches_its_text_and_the_file_is_the_generator_output() -> None:
    rows = build_rows()
    assert check(rows) == []
    expected = "".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows)
    assert OUT.read_text(encoding="utf-8") == expected


def test_the_set_has_100_texts_with_20_clean_and_only_known_kinds() -> None:
    rows = build_rows()
    assert len(rows) == 100
    assert sum(1 for r in rows if not r["spans"]) == 20
    assert {s["kind"] for r in rows for s in r["spans"]} <= KINDS
