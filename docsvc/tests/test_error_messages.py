"""Every error code a person can see has a message in English and Kiswahili (CLAUDE.md)."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from parsers.errors import USER_FACING_CODES

I18N = Path(__file__).resolve().parents[2] / "web" / "lib" / "i18n"
PREFIX = "statement.error."


def messages(lang: str) -> dict[str, str]:
    return json.loads((I18N / f"{lang}.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("lang", ["en", "sw"])
def test_every_user_facing_code_has_a_message(lang: str) -> None:
    for code in USER_FACING_CODES:
        text = messages(lang).get(PREFIX + code, "")
        assert text.strip(), f"{lang}: no message for {code}"


@pytest.mark.parametrize("lang", ["en", "sw"])
def test_there_are_no_messages_for_codes_that_do_not_exist(lang: str) -> None:
    keys = {key.removeprefix(PREFIX) for key in messages(lang) if key.startswith(PREFIX)}
    assert keys == set(USER_FACING_CODES)


def test_no_message_names_a_row_because_a_break_may_be_on_the_row_or_its_neighbour() -> None:
    for lang in ("en", "sw"):
        for key, text in messages(lang).items():
            if key.startswith(PREFIX):
                assert not any(char.isdigit() for char in text), f"{lang}:{key}"
                assert "row" not in text.lower().split(), f"{lang}:{key}"
                assert "mstari" not in text.lower(), f"{lang}:{key}"


def test_messages_never_call_a_statement_fake_or_say_the_ai_rejected_it() -> None:
    for lang in ("en", "sw"):
        for key, text in messages(lang).items():
            if key.startswith(PREFIX):
                lowered = text.lower()
                for banned in ("fake", "fraud", "forged", "rejected", "feki", "ulaghai"):
                    assert banned not in lowered, f"{lang}:{key}"
