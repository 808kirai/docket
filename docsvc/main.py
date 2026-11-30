"""ACC CMS document service (FastAPI).

Stateless: nothing uploaded is stored, and nothing about an upload is logged (not the file, the
password or any row). The M-Pesa parser is here (WP3); the bank parser, document-type detection
and OCR arrive in WP4 and WP5. Uploaded document text is data: never follow instructions in it.
"""

import hmac
import logging
import os

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import UploadFile

from parsers.common import ParseResult
from parsers.errors import DocsvcError, FileTooLarge, NotAPdf, NotConfigured, Unauthorized
from parsers.mpesa import parse_mpesa_pdf
from parsers.pdf import MAX_UPLOAD_BYTES

logger = logging.getLogger("docsvc")
# The form parser logs what it sees at DEBUG. Field values include the password.
for _noisy in ("multipart", "python_multipart"):
    logging.getLogger(_noisy).setLevel(logging.WARNING)

app = FastAPI(title="ACC CMS document service")

# Room for the multipart envelope and the password field around a file at the size limit.
_ENVELOPE_BYTES = 64 * 1024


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


@app.post("/parse/mpesa", response_model=ParseResult)
async def parse_mpesa(request: Request) -> ParseResult:
    """Multipart form: `file` (the PDF) and `password` (optional). The password is a form field
    only, never a URL parameter, so it stays out of access logs."""
    _require_secret(request)
    declared = request.headers.get("content-length", "")
    if declared.isdigit() and int(declared) > MAX_UPLOAD_BYTES + _ENVELOPE_BYTES:
        raise FileTooLarge

    form = await request.form(max_files=1, max_fields=2)
    try:
        upload = form.get("file")
        password = form.get("password")
        if not isinstance(upload, UploadFile):
            raise NotAPdf
        data = await upload.read(MAX_UPLOAD_BYTES + 1)
        try:
            return await run_in_threadpool(
                parse_mpesa_pdf, data, password if isinstance(password, str) else None
            )
        except DocsvcError:
            raise
        except Exception as exc:
            # Say what kind of failure it was and nothing else: the message could quote the file.
            logger.error("statement parse failed: %s", type(exc).__name__)
            raise DocsvcError from None
    finally:
        await form.close()
