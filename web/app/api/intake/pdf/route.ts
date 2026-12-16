// The working-copy PDF of the record on the page. Built by the document service; nothing is stored.
// Each request from one IP address counts against the shared rate limit before the document service is asked.
import { NextResponse } from "next/server";
import { buildHelpFormPdf } from "../../../../lib/intake/pdf";
import { pdfRequestSchema, readJson } from "../../../../lib/intake/api";
import { allowRequest, clientIp } from "../../../../lib/rate-limit/shared";
import { RATE_LIMITED_CODE } from "../../../../lib/rate-limit/messages";

const NO_STORE = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  const body = await readJson(request);
  if (!body.ok) return NextResponse.json({ error: { code: "bad_request" } }, { status: body.status });
  const parsed = pdfRequestSchema.safeParse(body.value);
  if (!parsed.success) return NextResponse.json({ error: { code: "bad_request" } }, { status: 400 });
  if (!(await allowRequest([{ kind: "intake_pdf_ip", value: clientIp(request.headers) }]))) {
    return NextResponse.json({ error: { code: RATE_LIMITED_CODE } }, { status: 429, headers: NO_STORE });
  }
  const result = await buildHelpFormPdf(parsed.data);
  if (!result.ok) return NextResponse.json({ error: { code: result.why } }, { status: 503 });
  return new Response(new Blob([result.bytes], { type: "application/pdf" }), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": 'attachment; filename="complaint-working-copy.pdf"',
      ...NO_STORE,
    },
  });
}
