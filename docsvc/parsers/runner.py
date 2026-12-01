"""Run a parser in a separate process that can be stopped.

An uploaded PDF is untrusted, and parsing it can hang or use a lot of memory. A thread cannot be
stopped and a ProcessPoolExecutor worker cannot be killed cleanly on Python 3.12, so every request
gets its own process (the "spawn" kind: a clean start, nothing inherited), one Pipe, and a timer
that kills it. At most MAX_PARALLEL_PARSES run at once; the others wait their turn.

What crosses the pipe is only plain bytes, never a pickled object, because the child has handled
an untrusted file:
  child -> parent: READY (one byte), as soon as the child is running and before anything else
  parent -> child: a JSON line {"kind", "password"}, then the PDF bytes (only after READY)
  child -> parent: b"R" + the result as JSON, or b"E" + {"code", "row_no"} for a known error
The parent checks both shapes again. A child that crashes, hangs or says anything else becomes
internal_error or parse_timeout. The password is sent over the pipe: not on the command line, not
in the environment.

Why READY: on Windows a child that is killed before it has taken over its end of the pipe leaves
the parent's send blocked for good (the parent still holds a copy of that end), so the time limit
did not hold and the request kept one of the slots forever. The parent now sends nothing until the
child says it is running. The one time limit covers all of it: start-up, READY, the send and the
parse. A child that dies is noticed at once, by watching the process as well as the pipe.
"""

from __future__ import annotations

import json
import multiprocessing
import sys
import threading
import time
from collections.abc import Callable
from multiprocessing.connection import Connection, wait
from typing import Any

from parsers.common import ParseResult
from parsers.errors import (
    DocsvcError,
    FileTooLarge,
    LayoutNotRecognised,
    NotAPdf,
    NoTextLayer,
    ParseTimeout,
    PasswordNeeded,
    TooManyPages,
    WrongPassword,
)

# Service limits (not app settings, and not legal rules).
PARSE_TIMEOUT_SECONDS = 30.0
MAX_PARALLEL_PARSES = 2
# Linux only: the most address space the child may use. Windows has no such limit to set.
CHILD_MEMORY_LIMIT_BYTES = 2 * 1024**3
# A result bigger than this is not a statement we asked for.
MAX_RESULT_BYTES = 32 * 1024 * 1024

_slots = threading.BoundedSemaphore(MAX_PARALLEL_PARSES)

# The first thing a child says: "I am running and have my end of the pipe".
READY = b"\x01"

# The only errors a child may report. Anything else it says is treated as a crash.
_KNOWN_ERRORS: dict[str, type[DocsvcError]] = {
    cls.code: cls
    for cls in (
        PasswordNeeded,
        WrongPassword,
        NotAPdf,
        FileTooLarge,
        TooManyPages,
        NoTextLayer,
        LayoutNotRecognised,
    )
}


def _limit_memory() -> None:
    if not sys.platform.startswith("linux"):
        return
    import resource

    _, hard = resource.getrlimit(resource.RLIMIT_AS)
    limit = (
        CHILD_MEMORY_LIMIT_BYTES
        if hard == resource.RLIM_INFINITY
        else min(CHILD_MEMORY_LIMIT_BYTES, hard)
    )
    resource.setrlimit(resource.RLIMIT_AS, (limit, hard))


def _load_parser(kind: str) -> Callable[[bytes, str | None], ParseResult]:
    if kind == "mpesa":
        from parsers.mpesa import parse_mpesa_pdf

        return parse_mpesa_pdf
    if kind == "bank":
        from parsers.bank import parse_bank_pdf

        return parse_bank_pdf
    raise ValueError("unknown parser")


def worker_main(conn: Connection) -> None:
    """The child process. Reads one request, writes one answer, and exits."""
    try:
        _limit_memory()
        request = json.loads(conn.recv_bytes())
        data = conn.recv_bytes()
        result = _load_parser(request["kind"])(data, request["password"])
        conn.send_bytes(b"R" + result.model_dump_json().encode())
    except DocsvcError as exc:
        conn.send_bytes(b"E" + json.dumps({"code": exc.code, "row_no": exc.row_no}).encode())
    except Exception:
        # Not even the exception's type: it might quote the file. The parent logs nothing either.
        conn.send_bytes(b'E{"code": "internal_error", "row_no": null}')
    finally:
        conn.close()


def _child_entry(conn: Connection, worker: Callable[[Connection], None]) -> None:
    """Where every child starts: say READY first, then do the work. Wrapping the worker here means
    the workers themselves (the real one and the test ones) know nothing about READY."""
    conn.send_bytes(READY)
    worker(conn)


def _wait_for_child(parent: Connection, process: Any, deadline: float) -> str:
    """Wait until the child has said something, has gone, or the deadline passes.

    "said": there is something to read (or the child hung up, which reading will show).
    "gone": the process has exited and left nothing to read.
    "late": the deadline passed with neither.
    Watching the process as well as the pipe is what notices a child that died on Windows, where
    the pipe alone can stay open and look alive.
    """
    ready = wait([parent, process.sentinel], max(0.0, deadline - time.monotonic()))
    if parent in ready or (ready and parent.poll(0)):
        return "said"
    return "gone" if ready else "late"


def _run_in_child(
    kind: str,
    data: bytes,
    password: str | None,
    timeout: float,
    worker: Callable[[Connection], None],
) -> bytes:
    """Start the child, send the request, and return its raw answer. Raises ParseTimeout if the
    whole run (start-up, READY, send and parse) takes longer than `timeout` seconds, and kills the
    child. An empty answer means it died. Waiting for one of the MAX_PARALLEL_PARSES slots comes
    before the clock starts. The slot is given back on every path."""
    with _slots:
        deadline = time.monotonic() + timeout
        context = multiprocessing.get_context("spawn")
        parent, child = context.Pipe(duplex=True)
        process = context.Process(target=_child_entry, args=(child, worker), daemon=True)
        timed_out = threading.Event()

        def stop() -> None:
            timed_out.set()
            process.kill()

        timer: threading.Timer | None = None
        started = False
        answer = b""
        try:
            process.start()
            started = True
            child.close()
            # The timer covers a send that blocks; the waits below cover everything else.
            timer = threading.Timer(max(0.0, deadline - time.monotonic()), stop)
            timer.start()
            try:
                where = _wait_for_child(parent, process, deadline)
                if where == "said" and parent.recv_bytes(len(READY)) == READY:
                    try:
                        parent.send_bytes(json.dumps({"kind": kind, "password": password}).encode())
                        parent.send_bytes(data)
                    except OSError:
                        pass  # the child is gone; whatever it managed to say is read below
                    where = _wait_for_child(parent, process, deadline)
                    if where == "said":
                        answer = parent.recv_bytes(MAX_RESULT_BYTES)
                if where == "late":
                    stop()
            except (EOFError, OSError):
                answer = b""
        finally:
            if timer is not None:
                timer.cancel()
            if started:
                if process.is_alive():
                    process.kill()
                process.join()
            parent.close()
        if timed_out.is_set():
            raise ParseTimeout
        return answer


def _decode(answer: bytes) -> ParseResult:
    tag, body = answer[:1], answer[1:]
    try:
        if tag == b"R":
            return ParseResult.model_validate_json(body)
        if tag == b"E":
            report: Any = json.loads(body)
            code, row_no = report["code"], report["row_no"]
            error = _KNOWN_ERRORS.get(code) if isinstance(code, str) else None
            if error is not None:
                valid = isinstance(row_no, int) and not isinstance(row_no, bool) and row_no > 0
                raise error(row_no=row_no if valid else None)
    except DocsvcError:
        raise
    except Exception:
        pass
    # An empty or odd answer: the child crashed, or said something it should not have.
    raise DocsvcError


def run_isolated(
    kind: str,
    data: bytes,
    password: str | None,
    *,
    timeout: float = PARSE_TIMEOUT_SECONDS,
    worker: Callable[[Connection], None] = worker_main,
) -> ParseResult:
    """Parse `data` with the `kind` parser in its own process. Raises DocsvcError with a stable
    code (the parser's own, parse_timeout, or internal_error)."""
    return _decode(_run_in_child(kind, data, password, timeout, worker))
