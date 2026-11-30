"""Stand-in child processes for testing the runner. Each takes the pipe and does one thing, so
they can be started by the "spawn" method (they must be importable by name)."""

from __future__ import annotations

import os
import sys
import time
from multiprocessing.connection import Connection


def sleeps_forever(conn: Connection) -> None:
    time.sleep(120)


def crashes(conn: Connection) -> None:
    os._exit(3)  # no answer, no clean exit


def exits_quietly_without_answering(conn: Connection) -> None:
    conn.close()


def says_garbage(conn: Connection) -> None:
    conn.send_bytes(b"Znot a protocol message")


def sends_a_pickle(conn: Connection) -> None:
    conn.send({"code": "wrong_password"})  # a pickled object: must never be trusted or read


def claims_a_code_it_may_not(conn: Connection) -> None:
    conn.send_bytes(b'E{"code": "unauthorized", "row_no": null}')


def sends_a_bad_result(conn: Connection) -> None:
    conn.send_bytes(b'R{"rows": 5}')


def reports_a_known_error(conn: Connection) -> None:
    conn.send_bytes(b'E{"code": "layout_not_recognised", "row_no": 7}')


def reports_a_bad_row_number(conn: Connection) -> None:
    conn.send_bytes(b'E{"code": "layout_not_recognised", "row_no": -4}')


def reports_its_command_line_and_environment(conn: Connection) -> None:
    conn.send_bytes(("|".join(sys.argv) + "|" + repr(dict(os.environ))).encode())


def reports_its_memory_limit(conn: Connection) -> None:
    from parsers.runner import _limit_memory

    _limit_memory()
    import resource

    conn.send_bytes(str(resource.getrlimit(resource.RLIMIT_AS)[0]).encode())


def answers_ok_after_reading(conn: Connection) -> None:
    conn.recv_bytes()  # the request
    conn.recv_bytes()  # the file
    conn.send_bytes(b"ok")
