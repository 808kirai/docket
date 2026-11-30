"""Invented names and numbers. Real people, phones and ID numbers never appear."""

from generators.rng import Rng

_ONSETS = ("b", "d", "k", "l", "m", "n", "s", "t", "w", "z", "ch", "mb", "nd", "ny", "kw")
_VOWELS = ("a", "e", "i", "o", "u")
_SHOP_WORDS = ("TRADERS", "STORES", "HARDWARE", "SUPPLIES", "GROCERS", "MOTORS", "CHEMIST")
_UTILITY_WORDS = ("POWER CO", "WATER CO", "INTERNET LTD", "SCHOOL FEES", "SACCO")


def _word(rng: Rng, syllables: int) -> str:
    return "".join(rng.choice(_ONSETS) + rng.choice(_VOWELS) for _ in range(syllables))


def person(rng: Rng) -> str:
    """An invented 'GIVEN SURNAME' in capitals, the way statements print names."""
    given = _word(rng, rng.between(2, 3))
    surname = _word(rng, rng.between(2, 3))
    return f"{given} {surname}".upper()


def shop(rng: Rng) -> str:
    return f"SAMPLE {_word(rng, 2).upper()} {rng.choice(_SHOP_WORDS)}"


def utility(rng: Rng) -> str:
    return f"SAMPLE {_word(rng, 2).upper()} {rng.choice(_UTILITY_WORDS)}"


def masked_phone(rng: Rng) -> str:
    """Statements mask phone numbers. Only a few digits are shown, and all of them are invented."""
    return f"2547{rng.between(0, 99):02d}***{rng.between(0, 999):03d}"


def digits(rng: Rng, length: int) -> str:
    return rng.text("0123456789", length)


def password(rng: Rng) -> str:
    """A synthetic password code. It protects nothing real."""
    return "SYN-" + rng.text("ABCDEFGHJKLMNPQRSTUVWXYZ23456789", 6)
