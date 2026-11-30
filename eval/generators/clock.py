"""Dates and times. Kenya is UTC+3 all year (no daylight saving), so a fixed offset is exact."""

from datetime import UTC, date, datetime, timedelta, timezone

NAIROBI = timezone(timedelta(hours=3), "EAT")

MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")


def local_text(moment: datetime) -> str:
    """Nairobi wall-clock time as printed on a statement: 2025-03-14 09:12:05."""
    return moment.strftime("%Y-%m-%d %H:%M:%S")


def utc_text(moment: datetime) -> str:
    """The same instant in UTC, as stored in the database: 2025-03-14T06:12:05Z."""
    as_utc = moment.replace(tzinfo=NAIROBI).astimezone(UTC)
    return as_utc.strftime("%Y-%m-%dT%H:%M:%SZ")


def day_text(day: date) -> str:
    """03-Jun-2025, English month names whatever the computer's language is."""
    return f"{day.day:02d}-{MONTHS[day.month - 1]}-{day.year}"


def long_day_text(day: date) -> str:
    """03 Jun 2025."""
    return f"{day.day:02d} {MONTHS[day.month - 1]} {day.year}"
