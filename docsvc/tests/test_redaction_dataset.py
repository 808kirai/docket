"""The redaction texts (eval/data/redaction.jsonl): is every planted item labelled, and only those?

The file is made by eval/generators/redaction.py. These tests do not check the redactor. They check
the data the redactor will be measured on: that each span cuts out exactly the planted text, that
each kind follows its format rule, that nothing that looks like PII is left unlabelled, and that
the invented numbers cannot be real ones.
"""

import json
import re
from collections import Counter
from pathlib import Path
from typing import Any

import pytest
from hypothesis import given
from hypothesis import strategies as st

import generators
from generators import redaction
from generators.redaction import (
    BAR_KINDS,
    EXTRA_KINDS,
    FAMOUS,
    GIVEN_NAMES,
    HARD_PLACES,
    KINDS,
    NICKNAMES,
    OPERATOR_PREFIXES,
    PLACES,
    SURNAMES,
    build_items,
    from_markup,
    to_jsonl,
)

DATA_FILE = Path(__file__).resolve().parents[2] / "eval" / "data" / "redaction.jsonl"
ITEMS: list[dict[str, Any]] = [
    json.loads(line) for line in DATA_FILE.read_text(encoding="utf-8").splitlines()
]
NAME_TOKENS = set(GIVEN_NAMES) | set(SURNAMES) | set(NICKNAMES)
HONORIFICS = {
    "mr",
    "mrs",
    "ms",
    "dr",
    "adv",
    "bw",
    "bwana",
    "mama",
    "mzee",
    "baba",
    "dem",
    "wakili",
}
SPAN_FIELDS = {"start", "end", "kind", "text"}


def spans_of(item: dict[str, Any]) -> list[dict[str, Any]]:
    return item["spans"]


def blanked(item: dict[str, Any]) -> str:
    """The text with every planted item replaced by spaces, so only unlabelled text is left."""
    text = item["text"]
    for span in spans_of(item):
        text = text[: span["start"]] + " " * (span["end"] - span["start"]) + text[span["end"] :]
    return text


# ---------------------------------------------------------------- the file itself


def test_the_committed_file_is_exactly_what_the_generator_writes():
    assert DATA_FILE.read_bytes() == to_jsonl(build_items())


def test_the_same_seed_gives_the_same_bytes_and_another_seed_changes_only_generated_texts():
    assert to_jsonl(build_items(redaction.DEFAULT_SEED)) == to_jsonl(build_items())
    other = build_items(7)
    for mine, theirs in zip(ITEMS, other, strict=True):
        if mine["source"] == "hand-written":
            assert mine == theirs
        else:
            assert mine["text"] != theirs["text"]


def test_the_default_seed_is_the_statements_default_seed():
    assert redaction.DEFAULT_SEED == generators.DEFAULT_SEED


def test_the_set_has_100_texts_in_three_languages_and_two_sources():
    assert len(ITEMS) == 100
    assert [item["id"] for item in ITEMS] == [f"r-{n:03d}" for n in range(1, 101)]
    assert Counter(item["lang"] for item in ITEMS) == {"en": 34, "sw": 33, "sheng": 33}
    assert Counter(item["source"] for item in ITEMS) == {"hand-written": 46, "generator": 54}
    assert len({item["text"] for item in ITEMS}) == 100, "no two texts are the same"


def test_20_texts_are_clean_and_80_have_planted_items():
    clean = [item for item in ITEMS if not spans_of(item)]
    assert len(clean) == 20
    assert Counter(item["lang"] for item in clean) == {"en": 7, "sw": 7, "sheng": 6}
    assert all("clean" in item["tags"] for item in clean)
    assert all("clean" not in item["tags"] for item in ITEMS if spans_of(item))


def test_every_item_says_it_is_dev_model_drafted_and_not_yet_checked_by_a_person():
    for item in ITEMS:
        assert item["split"] == "dev"
        assert item["drafted_by"] == "model"
        assert item["reviewed_by"] is None
    assert "_test" not in DATA_FILE.name


def test_texts_are_plain_ascii_so_python_and_javascript_offsets_agree():
    for item in ITEMS:
        text = item["text"]
        assert text.isascii() and text.isprintable(), item["id"]
        assert text == text.strip() and text, item["id"]
        assert not re.search(r"[{}<>]", text), f"a slot or markup is left in {item['id']}"


# ---------------------------------------------------------------- spans


@pytest.mark.parametrize("item", ITEMS, ids=lambda item: item["id"])
def test_every_span_cuts_out_exactly_its_planted_text(item: dict[str, Any]):
    text, previous_end = item["text"], 0
    for span in spans_of(item):
        assert set(span) == SPAN_FIELDS
        assert span["kind"] in KINDS
        assert 0 <= span["start"] < span["end"] <= len(text)
        assert text[span["start"] : span["end"]] == span["text"]
        assert span["text"] == span["text"].strip(), "no space at either end of a span"
        assert span["start"] >= previous_end, "spans are in order and never overlap"
        previous_end = span["end"]


def test_the_planted_items_cover_every_kind_in_every_language():
    kinds = Counter(span["kind"] for item in ITEMS for span in spans_of(item))
    assert {kind: kinds[kind] for kind in BAR_KINDS} == {"person": 79, "phone": 45, "id_number": 21}
    assert all(kinds[kind] >= 5 for kind in EXTRA_KINDS), kinds
    for lang in ("en", "sw", "sheng"):
        in_lang = Counter(
            span["kind"] for item in ITEMS if item["lang"] == lang for span in spans_of(item)
        )
        assert in_lang["person"] >= 20 and in_lang["phone"] >= 10 and in_lang["id_number"] >= 5
        assert in_lang["email"] + in_lang["kra_pin"] + in_lang["account"] >= 4, lang


# ---------------------------------------------------------------- the format of each kind


def phone_as_local_number(text: str) -> str:
    digits = re.sub(r"\D", "", text)
    if len(digits) == 9:
        return "0" + digits
    if len(digits) == 12 and digits.startswith("254"):
        return "0" + digits[3:]
    return digits


def spans_of_kind(kind: str) -> list[tuple[dict[str, Any], dict[str, Any]]]:
    return [(item, span) for item in ITEMS for span in spans_of(item) if span["kind"] == kind]


def test_a_person_is_made_of_name_tokens_and_initials_only_never_an_honorific():
    for item, span in spans_of_kind("person"):
        tokens = [token.strip(".").lower() for token in span["text"].split()]
        assert tokens, item["id"]
        assert tokens[0] not in HONORIFICS, f"{item['id']}: the title stays outside the span"
        for token in tokens:
            assert token in NAME_TOKENS or len(token) <= 2, (item["id"], token)
            assert len(token) > 1 or token.isalpha()


def test_every_phone_is_an_invented_looking_kenyan_number_in_a_typed_format():
    for item, span in spans_of_kind("phone"):
        text = span["text"]
        assert text[0] in "0123456789+(" and text[-1].isdigit(), item["id"]
        assert text.count("(") == text.count(")"), f"{item['id']}: a bracket is split by the span"
        local = phone_as_local_number(text)
        assert len(local) == 10 and local[:4] in OPERATOR_PREFIXES, (item["id"], text)
        assert local[4:7] == "000", "the fake-looking part of every planted number"
        # Brackets that wrap the whole number stay outside the span.
        before = item["text"][span["start"] - 1 : span["start"]]
        after = item["text"][span["end"] : span["end"] + 1]
        assert (before == "(") == (after == ")") or "(" in text, item["id"]


def test_phones_come_in_every_typed_shape_so_the_redactor_is_not_measured_on_one():
    tags = {tag for item in ITEMS for tag in item["tags"]}
    assert {"phone_spaced", "phone_bracketed", "phone_intl", "phone_no_zero"} <= tags
    lengths = {len(re.sub(r"\D", "", span["text"])) for _, span in spans_of_kind("phone")}
    assert lengths == {9, 10, 12}
    prefixes = {phone_as_local_number(span["text"])[:2] for _, span in spans_of_kind("phone")}
    assert prefixes == {"07", "01"}


def test_every_id_number_is_8_digits_starting_5_to_9_or_7_digits_starting_0():
    seen: set[int] = set()
    for item, span in spans_of_kind("id_number"):
        assert re.fullmatch(r"[0-9]+( [0-9]+)*", span["text"]), item["id"]
        digits = span["text"].replace(" ", "")
        seen.add(len(digits))
        if len(digits) == 8:
            assert digits[0] in "56789", f"{item['id']}: could be an issued number"
        else:
            assert len(digits) == 7 and digits[0] == "0", f"{item['id']}: could be an issued number"
    assert seen == {7, 8}
    assert len({span["text"].replace(" ", "")[0] for _, span in spans_of_kind("id_number")}) >= 4


def test_kra_pins_accounts_and_emails_follow_their_invented_formats():
    for item, span in spans_of_kind("kra_pin"):
        assert re.fullmatch(r"[APap]9[0-9]{8}[A-Za-z]", span["text"]), item["id"]
    for item, span in spans_of_kind("account"):
        assert re.fullmatch(r"[0-9]+( [0-9]+)*", span["text"]), item["id"]
        digits = span["text"].replace(" ", "")
        assert 10 <= len(digits) <= 13 and digits[0] == "9", item["id"]
    for item, span in spans_of_kind("email"):
        assert re.fullmatch(
            r"[a-z0-9.]+@(example\.com|example\.org|example\.net|mail\.example\.com)", span["text"]
        ), item["id"]


# ---------------------------------------------------------------- nothing is left unlabelled


@pytest.mark.parametrize("item", ITEMS, ids=lambda item: item["id"])
def test_nothing_that_looks_like_pii_is_left_outside_the_spans(item: dict[str, Any]):
    outside = blanked(item)
    long_digits = re.search(r"\d(?:[\s().+-]?\d){6,}", outside)
    if "decoy_number" in item["tags"]:
        assert long_digits and not spans_of(item), "a decoy is a clean text with a long number"
    else:
        assert not long_digits, f"{item['id']}: a long number is not labelled"
    assert "@" not in outside, f"{item['id']}: an email is not labelled"
    assert not re.search(r"\b[ap][0-9]{9}[a-z]\b", outside, re.IGNORECASE), item["id"]
    words = set(re.findall(r"[a-z]+", outside.lower()))
    assert not words & NAME_TOKENS, f"{item['id']}: a name is not labelled: {words & NAME_TOKENS}"


def test_no_name_is_a_famous_person_or_a_place_or_an_ordinary_word_the_texts_use():
    assert not NAME_TOKENS & set(FAMOUS)
    place_words = {word for place in PLACES + list(HARD_PLACES) for word in place.split()}
    assert not NAME_TOKENS & place_words, "a place and a name must not share a word"
    for lang, templates in redaction.PII_TEMPLATES.items():
        for template, _ in templates:
            words = set(re.findall(r"[a-z]+", re.sub(r"<[A-Z0-9]+>", " ", template)))
            assert not words & NAME_TOKENS, (lang, template)
    for lang, templates in redaction.CLEAN_TEMPLATES.items():
        for template in templates:
            words = set(re.findall(r"[a-z]+", re.sub(r"<[A-Z0-9]+>", " ", template)))
            assert not words & NAME_TOKENS, (lang, template)


# ---------------------------------------------------------------- the awkward cases are all there


def test_every_way_people_type_on_a_phone_appears_in_the_set():
    tags = Counter(tag for item in ITEMS for tag in item["tags"])
    required = [
        "lowercase", "no_punct", "caps", "initials", "name_at_start", "nickname", "code_switch",
        "phone_spaced", "phone_bracketed", "phone_intl", "phone_no_zero", "id_spaced",
        "id_7_digits", "id_8_digits", "hard_negative", "decoy_number", "clean",
    ]  # fmt: skip
    for tag in required:
        assert tags[tag] >= 2, f"too few texts tagged {tag}: {tags[tag]}"
    assert tags["lowercase"] >= 60 and tags["no_punct"] >= 60, "phone typing is mostly lower case"


def test_tags_that_can_be_read_off_the_text_agree_with_the_text():
    for item in ITEMS:
        text = item["text"]
        assert ("lowercase" in item["tags"]) == (text == text.lower()), item["id"]
        assert ("no_punct" in item["tags"]) == (not re.search(r"[.,;:!?\"']", text)), item["id"]
        has_bracket = any(
            "(" in span["text"] or text[span["start"] - 1 : span["start"]] == "("
            for span in spans_of(item)
            if span["kind"] == "phone"
        )
        assert ("phone_bracketed" in item["tags"]) == has_bracket, item["id"]


def test_the_decoys_and_hard_negatives_are_clean_texts():
    for item in ITEMS:
        if {"decoy_number", "hard_negative"} & set(item["tags"]):
            assert not spans_of(item), item["id"]


# ---------------------------------------------------------------- the markup and the spans


_WORDS = st.text(alphabet="abcdefghij klm0123456789", min_size=1, max_size=12).filter(
    lambda s: s == s.strip()
)
_PIECES = st.lists(st.tuples(_WORDS, st.sampled_from([None, *KINDS])), min_size=1, max_size=8)
_MARK_OF_KIND = {kind: mark for mark, kind in redaction._KIND_OF_MARK.items()}


@given(pieces=_PIECES)
def test_markup_and_assembly_give_the_same_text_and_spans_as_the_pieces(
    pieces: list[tuple[str, str | None]],
):
    text, spans = redaction.assemble(pieces)
    markup = "".join(
        chunk if kind is None else f"{{{_MARK_OF_KIND[kind]}:{chunk}}}" for chunk, kind in pieces
    )
    assert redaction.assemble(from_markup(markup)) == (text, spans)
    assert text == "".join(chunk for chunk, _ in pieces)
    assert [span["text"] for span in spans] == [c for c, kind in pieces if kind is not None]
    for span in spans:
        assert text[span["start"] : span["end"]] == span["text"]


def test_a_stray_brace_in_the_markup_is_an_error_not_a_silent_miss():
    with pytest.raises(ValueError):
        from_markup("call {p:peter ochieng and {ph:0722 000 481}")
