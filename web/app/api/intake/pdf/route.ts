// The working-copy PDF of the record on the page. Built by the document service; nothing is stored.
import { NextResponse } from "next/server";
import { buildHelpFormPdf } from "../../../../lib/intake/pdf";
import { pdfRequestSchema, readJson } from "../../../../lib/intake/api";

export async function POST(request: Request) {
  const body = await readJson(request);
  if (!body.ok) return NextResponse.json({ error: { code: "bad_request" } }, { status: body.status });
  const parsed = pdfRequestSchema.safeParse(body.value);
  if (!parsed.success) return NextResponse.json({ error: { code: "bad_request" } }, { status: 400 });
  const result = await buildHelpFormPdf(parsed.data);
  if (!result.ok) return NextResponse.json({ error: { code: result.why } }, { status: 503 });
  return new Response(new Blob([result.bytes], { type: "application/pdf" }), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": 'attachment; filename="complaint-working-copy.pdf"',
      "Cache-Control": "no-store",
    },
  });
}
