// One turn of the intake chat. The model's reply and suggestions come back; nothing is saved here.
// The person's text is redacted inside intakeTurn (lib/redact.ts, then lib/llm.ts) before any call.
import { NextResponse } from "next/server";
import { intakeTurn } from "../../../../lib/intake/turn";
import { readJson, turnRequestSchema } from "../../../../lib/intake/api";

export async function POST(request: Request) {
  const body = await readJson(request);
  if (!body.ok) return NextResponse.json({ error: { code: "bad_request" } }, { status: body.status });
  const parsed = turnRequestSchema.safeParse(body.value);
  if (!parsed.success) return NextResponse.json({ error: { code: "bad_request" } }, { status: 400 });
  const result = await intakeTurn({
    scope: parsed.data.scope,
    form: parsed.data.form,
    personText: parsed.data.personText,
  });
  if (!result.ok) return NextResponse.json({ error: { code: "unavailable" } }, { status: 503 });
  return NextResponse.json(result.output, { headers: { "Cache-Control": "no-store" } });
}
