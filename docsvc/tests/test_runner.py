"""The isolated process: it has a time limit, a cap on how many run at once, and its answer is
never trusted."""

from __future__ import annotations

import multiprocessing
import secrets
import sys
import threading
import time

import fake_workers as fake
import pytest
from golden import EXPECTED_ROWS, PASSWORD, PRINTED, SUMMARY
from pdfmaker import build_statement_pdf, encrypt

from parsers import runner
from parsers.errors import (
    DocsvcError,
    LayoutNotRecognised,
    ParseTimeout,
    WrongPassword,
)
from parsers.mpesa import parse_mpesa_pdf
from parsers.runner import MAX_PARALLEL_PARSES, PARSE_TIMEOUT_SECONDS, run_isolated


def no_child_is_left() -> bool:
    return multiprocessing.active_children() == []


# ---- the real worker ----------------------------------------------------------------------------


def test_the_limits_are_the_agreed_named_constants() -> None:
    assert PARSE_TIMEOUT_SECONDS == 30
    assert MAX_PARALLEL_PARSES == 2


def test_a_real_parse_in_a_child_gives_the_same_result_as_in_this_process() -> None:
    pdf = encrypt(build_statement_pdf(PRINTED, summary=SUMMARY), PASSWORD)

    result = run_isolated("mpesa", pdf, PASSWORD)

    assert result == parse_mpesa_pdf(pdf, PASSWORD)
    assert result.rows == EXPECTED_ROWS
    assert no_child_is_left()


def test_the_childs_errors_come_back_as_the_same_errors() -> None:
    pdf = encrypt(build_statement_pdf(PRINTED), PASSWORD)
    with pytest.raises(WrongPassword):
        run_isolated("mpesa", pdf, "000000")

    bad = [{**row, "time": "7th March"} if i == 1 else row for i, row in enumerate(PRINTED)]
    with pytest.raises(LayoutNotRecognised) as info:
        run_isolated("mpesa", build_statement_pdf(bad), None)
    assert info.value.row_no == 2
    assert no_child_is_left()


def test_an_unknown_kind_is_an_internal_error_not_a_hang() -> None:
    with pytest.raises(DocsvcError) as info:
        run_isolated("telegram", b"x", None)
    assert info.value.code == "internal_error"


# ---- the time limit -----------------------------------------------------------------------------


def test_a_parse_that_runs_too_long_is_stopped_and_reported_as_parse_timeout() -> None:
    started = time.monotonic()

    with pytest.raises(ParseTimeout) as info:
        run_isolated("mpesa", b"x", None, timeout=1.0, worker=fake.sleeps_forever)

    assert info.value.code == "parse_timeout"
    assert time.monotonic() - started < 15  # nowhere near the 120 seconds the child wanted
    assert no_child_is_left()  # killed and collected, not left running


def test_a_big_upload_to_a_child_that_never_reads_it_still_times_out() -> None:
    # The send itself would block: the timer, not the send, ends it.
    with pytest.raises(ParseTimeout):
        run_isolated("mpesa", b"\0" * 5_000_000, None, timeout=1.0, worker=fake.sleeps_forever)
    assert no_child_is_left()


# ---- a child that crashes or lies ---------------------------------------------------------------


@pytest.mark.parametrize(
    "worker",
    [
        fake.crashes,
        fake.exits_quietly_without_answering,
        fake.says_garbage,
        fake.sends_a_pickle,
        fake.claims_a_code_it_may_not,
        fake.sends_a_bad_result,
    ],
    ids=lambda worker: worker.__name__,
)
def test_a_child_that_crashes_or_says_anything_odd_is_an_internal_error(worker) -> None:
    with pytest.raises(DocsvcError) as info:
        run_isolated("mpesa", b"x", None, timeout=20.0, worker=worker)

    assert type(info.value) is DocsvcError
    assert info.value.code == "internal_error"
    assert info.value.http_status == 500
    assert no_child_is_left()


def test_a_known_error_from_the_child_keeps_its_code_and_row_number() -> None:
    with pytest.raises(LayoutNotRecognised) as info:
        run_isolated("mpesa", b"x", None, timeout=20.0, worker=fake.reports_a_known_error)
    assert info.value.row_no == 7


def test_a_row_number_that_makes_no_sense_is_dropped() -> None:
    with pytest.raises(LayoutNotRecognised) as info:
        run_isolated("mpesa", b"x", None, timeout=20.0, worker=fake.reports_a_bad_row_number)
    assert info.value.row_no is None


# ---- what the child is and is not given ---------------------------------------------------------


def test_the_password_is_not_on_the_childs_command_line_or_in_its_environment() -> None:
    password = secrets.token_hex(8)  # made fresh each run, so no password sits in the source

    answer = runner._run_in_child(
        "mpesa", b"x", password, 20.0, fake.reports_its_command_line_and_environment
    )

    assert answer
    assert password.encode() not in answer


def test_the_child_really_receives_the_request_and_the_file() -> None:
    answer = runner._run_in_child("mpesa", b"x" * 1000, "pw", 20.0, fake.answers_ok_after_reading)
    assert answer == b"ok"


@pytest.mark.skipif(not sys.platform.startswith("linux"), reason="address-space limits are Linux")
def test_on_linux_the_child_gets_an_address_space_limit() -> None:
    answer = runner._run_in_child("mpesa", b"x", None, 20.0, fake.reports_its_memory_limit)

    assert int(answer) == runner.CHILD_MEMORY_LIMIT_BYTES


# ---- how many run at once -----------------------------------------------------------------------


def test_only_two_parses_run_at_once_and_a_third_waits_for_a_free_slot() -> None:
    assert MAX_PARALLEL_PARSES == 2
    taken = [runner._slots.acquire(), runner._slots.acquire()]
    finished = threading.Event()

    def third() -> None:
        runner._run_in_child("mpesa", b"x", None, 20.0, fake.answers_ok_after_reading)
        finished.set()

    thread = threading.Thread(target=third, daemon=True)
    try:
        thread.start()
        assert not finished.wait(1.5)  # waiting, not running
        assert multiprocessing.active_children() == []  # and no process was started for it
    finally:
        runner._slots.release()
        runner._slots.release()
    assert finished.wait(30)
    thread.join()
    assert taken == [True, True]
    assert no_child_is_left()
