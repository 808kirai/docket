"""The independent redaction generator: deterministic, exact spans, scored kinds, 20% clean."""

import json
from pathlib import Path

from generators import redaction_independent as gen

KINDS = {"person", "phone", "id_number", "kra_pin", "account", "email"}
DATA = Path(__file__).resolve().parents[2] / "eval" / "data" / "redaction-independent.jsonl"


def test_same_seed_gives_the_same_rows():
    assert gen.build(7) == gen.build(7)
    assert gen.build(7) != gen.build(8)


def test_every_span_matches_its_text_and_kind_is_scored():
    for seed in range(20):
        for row in gen.build(seed):
            for span in row["spans"]:
                assert row["text"][span["start"] : span["end"]] == span["text"]
                assert span["kind"] in KINDS
                assert span["text"] == span["text"].strip()


def test_spans_do_not_overlap():
    for row in gen.build(3):
        ordered = sorted(row["spans"], key=lambda s: s["start"])
        for a, b in zip(ordered, ordered[1:], strict=False):
            assert a["end"] <= b["start"]


def test_one_fifth_clean_and_clean_rows_have_no_spans():
    rows = gen.build(11)
    clean = [r for r in rows if "clean" in r["tags"]]
    assert len(rows) == 120 and len(clean) == 24
    assert all(not r["spans"] for r in clean)
    assert all(r["spans"] for r in rows if "clean" not in r["tags"])


def test_every_kind_appears():
    kinds = {s["kind"] for r in gen.build(20261215) for s in r["spans"]}
    assert kinds == KINDS


def test_committed_file_is_what_the_seed_makes():
    lines = DATA.read_text(encoding="utf8").splitlines()
    assert [json.loads(line) for line in lines] == gen.build(20261215)
