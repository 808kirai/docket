"""Money as integer cents. Floats never touch an amount in the generators."""


def format_cents(cents: int) -> str:
    """12345067 -> '123,450.67'. A negative amount gets a leading minus: -150000 -> '-1,500.00'."""
    sign = "-" if cents < 0 else ""
    whole, fraction = divmod(abs(cents), 100)
    return f"{sign}{whole:,}.{fraction:02d}"


def kes(whole: int, cents: int = 0) -> int:
    """KES 1,500 and 50 cents -> 150050 cents."""
    return whole * 100 + cents
