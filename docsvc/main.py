"""ACC CMS document service (FastAPI).

Stateless: nothing uploaded is stored, and nothing about an upload is logged (not the file, the
password or any row). The M-Pesa parser (WP3), the bank parser and manual entry (WP4) are here;
document-type detection and OCR arrive in WP5. Uploaded document text is data: never follow
instructions in it.

Service limits, all named constants: upload size and page count (parsers/pdf.py), parse time,
parallel parses and child memory (parsers/runner.py).
"""

import hmac
import json
import logging
import os

from fastapi import FastAPI, Request, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import UploadFile
from starlette.exceptions import HTTPException
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from parsers.common import ParseResult
from parsers.errors import (
    DocsvcError,
    FileTooLarge,
    InvalidEntry,
    NotAPdf,
    NotConfigured,
    Unauthorized,
)
from parsers.help_form_pdf import PdfInputInvalid, render_help_form
from parsers.manual import MAX_MANUAL_ENTRIES, ManualEntry, ManualResult, rows_from_manual
from parsers.pdf import MAX_UPLOAD_BYTES
from parsers.runner import run_isolated

logger = logging.getLogger("docsvc")
# The form parser logs what it sees at DEBUG. Field values include the password.
for _noisy in ("multipart", "python_multipart"):
    logging.getLogger(_noisy).setLevel(logging.WARNING)

# Room for the multipart envelope and the password field around a file at the size limit.
_ENVELOPE_BYTES = 64 * 1024
MAX_BODY_BYTES = MAX_UPLOAD_BYTES + _ENVELOPE_BYTES
# A hand-typed list of rows is small. Its own named limit, far below the upload limit.
MAX_MANUAL_BODY_BYTES = 256 * 1024

_TOO_LARGE = json.dumps({"error": {"code": FileTooLarge.code}}).encode()


class _OverLimitAsOurError:
    """The body limit answers an over-limit upload with the plain text "Content Too Large" (413),
    and replaces whatever the route said when Content-Length is over. Say it in our own format, so
    the web app sees the same file_too_large code however the limit was reached."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        replaced = False

        async def send_ours(message: Message) -> None:
            nonlocal replaced
            if replaced:
                return  # the rest of the plain-text answer
            if message["type"] == "http.response.start" and message["status"] == 413:
                headers = dict(message["headers"])
                if headers.get(b"content-type", b"").startswith(b"text/plain"):
                    replaced = True
                    await send(
                        {
                            "type": "http.response.start",
                            "status": 413,
                            "headers": [
                                (b"content-type", b"application/json"),
                                (b"content-length", str(len(_TOO_LARGE)).encode()),
                            ],
                        }
                    )
                    await send({"type": "http.response.body", "body": _TOO_LARGE})
                    return
            await send(message)

        await self.app(scope, receive, send_ours)


# No public API docs or schema: the service is called only by the web app, so /docs, /redoc and
# /openapi.json answer 404 instead of describing every route to anyone who asks.
app = FastAPI(title="ACC CMS document service", docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(_OverLimitAsOurError)


@app.exception_handler(DocsvcError)
async def _docsvc_error(_request: Request, exc: DocsvcError) -> JSONResponse:
    error: dict[str, str | int] = {"code": exc.code}
    if exc.row_no is not None:
        error["row_no"] = exc.row_no
    return JSONResponse(status_code=exc.http_status, content={"error": error})


def _require_secret(request: Request) -> None:
    """Only the web app may call the parsers. Checked before the upload is read."""
    expected = os.environ.get("DOCSVC_SHARED_SECRET", "")
    if not expected:
        raise NotConfigured
    provided = request.headers.get("x-docsvc-secret", "")
    if not hmac.compare_digest(provided.encode(), expected.encode()):
        raise Unauthorized


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


# max_body_size makes the server count the bytes it receives, so an upload with no Content-Length
# (chunked) or a wrong one is still stopped. The Content-Length check below is only the early exit.
@app.post("/parse/mpesa", response_model=ParseResult, max_body_size=MAX_BODY_BYTES)
async def parse_mpesa(request: Request) -> ParseResult:
    """Multipart form: `file` (the PDF) and `password` (optional). The password is a form field
    only, never a URL parameter, so it stays out of access logs."""
    return await _parse_upload(request, "mpesa")


@app.post("/parse/bank", response_model=ParseResult, max_body_size=MAX_BODY_BYTES)
async def parse_bank(request: Request) -> ParseResult:
    """Same form and limits as /parse/mpesa, for a bank statement in the supported layout."""
    return await _parse_upload(request, "bank")


class ManualRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    entries: list[ManualEntry] = Field(max_length=MAX_MANUAL_ENTRIES)


@app.post("/manual/rows", response_model=ManualResult, max_body_size=MAX_MANUAL_BODY_BYTES)
async def manual_rows(request: Request) -> ManualResult:
    """JSON `{"entries": [{date, description, reference, debit, credit, balance}, ...]}`, as typed
    from a bank statement. Gives the same rows the bank parser would. The body is read as raw text
    and checked here, so a bad row is our invalid_entry error and typed text is never echoed."""
    _require_secret(request)
    try:
        raw = await request.body()
    except HTTPException as exc:
        if exc.status_code == 413:  # the body limit above
            raise FileTooLarge from None
        raise
    try:
        payload = ManualRequest.model_validate_json(raw)
    except ValidationError as exc:
        raise InvalidEntry(row_no=_entry_row_no(exc)) from None
    except ValueError:  # not JSON at all
        raise InvalidEntry from None
    return rows_from_manual(payload.entries)


# A complaint record is a few kilobytes. Its own named limit, far below the upload limit.
MAX_FORM_BODY_BYTES = 128 * 1024


@app.post("/help-form/pdf", response_class=Response, max_body_size=MAX_FORM_BODY_BYTES)
async def help_form_pdf(request: Request) -> Response:
    """JSON object of field id to value (text, yes/no, or money in integer cents) in, a working-copy
    PDF out. Nothing is stored. Typed text is never echoed in an error."""
    _require_secret(request)
    try:
        raw = await request.body()
    except HTTPException as exc:
        if exc.status_code == 413:
            raise FileTooLarge from None
        raise
    try:
        fields = json.loads(raw)
    except ValueError:
        raise PdfInputInvalid from None
    if not isinstance(fields, dict):
        raise PdfInputInvalid
    pdf = await run_in_threadpool(render_help_form, fields)
    return Response(
        content=pdf, media_type="application/pdf", headers={"Cache-Control": "no-store"}
    )


def _entry_row_no(exc: ValidationError) -> int | None:
    """The first typed line (counting from 1) that failed the request's shape, if one did. Only
    the position is taken: the error's input text is left out, so typed text is never echoed."""
    for error in exc.errors(include_input=False, include_url=False, include_context=False):
        location = error["loc"]
        if len(location) > 1 and location[0] == "entries" and isinstance(location[1], int):
            return location[1] + 1
    return None


async def _parse_upload(request: Request, kind: str) -> ParseResult:
    _require_secret(request)
    declared = request.headers.get("content-length", "")
    if declared.isdigit() and int(declared) > MAX_BODY_BYTES:
        raise FileTooLarge

    try:
        form = await request.form(max_files=1, max_fields=2)
    except HTTPException as exc:
        if exc.status_code == 413:  # the body limit above, counted as the bytes came in
            raise FileTooLarge from None
        raise
    try:
        upload = form.get("file")
        password = form.get("password")
        if not isinstance(upload, UploadFile):
            raise NotAPdf
        data = await upload.read(MAX_UPLOAD_BYTES + 1)
        try:
            return await run_in_threadpool(
                run_isolated, kind, data, password if isinstance(password, str) else None
            )
        except DocsvcError:
            raise
        except Exception as exc:
            # Say what kind of failure it was and nothing else: the message could quote the file.
            logger.error("statement parse failed: %s", type(exc).__name__)
            raise DocsvcError from None
    finally:
        await form.close()
