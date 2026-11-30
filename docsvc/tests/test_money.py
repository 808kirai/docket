import pytest
from hypothesis import given
from hypothesis import strategies as st

from parsers.money import MAX_CENTS, MoneyError, format_cents, parse_amount_cents, parse_cents


@pytest.mark.parametrize(
    ("text", "cents"),
    [
        ("1,234.50", 123_450),
        ("0.00", 0),
        ("0", 0),
        ("5", 500),
        ("5.5", 550),
        ("1234", 123_400),
        ("12,345,678.90", 1_234_567_890),
        ("-1,500.00", -150_000),
        ("+20.00", 2_000),
        ("  12.34 ", 1_234),
        ("−1.00", -100),  # a typographic minus sign
        ("1 234.00".replace(" ", ""), 123_400),  # a no-break space is dropped
        ("90,071,992,547,409.91", MAX_CENTS),
    ],
)
def test_reads_amounts_exactly(text: str, cents: int) -> None:
    assert parse_cents(text) == cents


@pytest.mark.parametrize(
    "text",
    [
        "",
        "   ",
        "abc",
        "1.234",  # three decimals: would have to round
        "1,23,456.00",  # grouping that is not thousands
        "1,2345.00",
        "1e3",
        "1.",
        ".50",
        "--1",
        "1 000.00",
        "NaN",
        "inf",
        "1,234.5.0",
        "KES 5",
        "١٢٣",  # Arabic-Indic digits: int() would accept them, we do not
        "90,071,992,547,409.92",  # one cent over what a JavaScript number holds exactly
    ],
)
def test_refuses_what_it_cannot_read_exactly(text: str) -> None:
    with pytest.raises(MoneyError):
        parse_cents(text)


def test_amount_columns_take_the_direction_from_the_column() -> None:
    assert parse_amount_cents("") == 0
    assert parse_amount_cents("   ") == 0
    assert parse_amount_cents("1,500.00") == 150_000
    assert parse_amount_cents("-1,500.00") == 150_000


@given(st.integers(min_value=-MAX_CENTS, max_value=MAX_CENTS))
def test_text_to_cents_to_text_round_trips(cents: int) -> None:
    assert parse_cents(format_cents(cents)) == cents


@given(st.integers(min_value=0, max_value=MAX_CENTS))
def test_formatted_money_has_two_decimals_and_thousands_commas(cents: int) -> None:
    text = format_cents(cents)
    whole, _, frac = text.partition(".")
    assert len(frac) == 2
    assert whole.replace(",", "").isdigit()
    assert all(len(group) == 3 for group in whole.split(",")[1:])


@given(st.integers(min_value=0, max_value=10**12), st.integers(min_value=0, max_value=99))
def test_amount_is_whole_times_100_plus_fraction_with_no_floating_point(
    whole: int, frac: int
) -> None:
    result = parse_cents(f"{whole}.{frac:02d}")
    assert result == whole * 100 + frac
    assert type(result) is int


@given(st.text(max_size=20))
def test_any_text_either_gives_an_int_in_range_or_a_money_error(text: str) -> None:
    try:
        result = parse_cents(text)
    except MoneyError:
        return
    assert type(result) is int
    assert -MAX_CENTS <= result <= MAX_CENTS
