"""Stand-in child entry points: a child that goes wrong BEFORE it reaches the worker.

The runner starts every child at `parsers.runner._child_entry(conn, worker)`, which says READY and
then runs the worker. A test swaps that entry for one of these to make the child hang or die before
it ever says READY. They are importable by name because the "spawn" method needs that.
"""

from __future__ import annotations

import os
import time
from collections.abc import Callable
from multiprocessing.connection import Connection

READY = b"\x01"  # the same byte parsers.runner.READY holds


def dies_before_ready(conn: Connection, worker: Callable[[Connection], None]) -> None:
    os._exit(3)  # gone before saying anything


def hangs_before_ready(conn: Connection, worker: Callable[[Connection], None]) -> None:
    time.sleep(120)  # alive, but never says READY


def says_ready_late(conn: Connection, worker: Callable[[Connection], None]) -> None:
    time.sleep(1.5)  # a slow start, as on a loaded Windows machine
    conn.send_bytes(READY)
    worker(conn)
