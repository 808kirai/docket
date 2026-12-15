// One turn of the intake chat. The model's reply and suggestions come back; nothing is saved here.
// The person's text is redacted inside intakeTurn (lib/redact.ts, then lib/llm.ts) before any call.
import { NextResponse } from "next/server";
import { intakeTurn } from "../../../../lib/intake/turn";
import { readJson, turnRequestSchema } from "../../../../lib/intake/api";
import { RATE_LIMITED_CODE } from "../../../../lib/rate-limit/messages";
import { allowRequest, clientIp } from "../../../../lib/rate-limit/shared";

export async function POST(request: Request) {
  const body = await readJson(request);
  if (!body.ok) return NextResponse.json({ error: { code: "bad_request" } }, { status: body.status });
  const parsed = turnRequestSchema.safeParse(body.value);
  if (!parsed.success) return NextResponse.json({ error: { code: "bad_request" } }, { status: 400 });
  // Turns per IP address, counted by every server instance, before the model is asked (fails open).
  if (!(await allowRequest([{ kind: "intake_turn_ip", value: clientIp(request.headers) }]))) {
    return NextResponse.json({ error: { code: RATE_LIMITED_CODE } }, { status: 429, headers: { "Cache-Control": "no-store" } });
  }
  const result = await intakeTurn({
    scope: parsed.data.scope,
    form: parsed.data.form,
    personText: parsed.data.personText,
  });
  if (!result.ok) return NextResponse.json({ error: { code: "unavailable" } }, { status: 503 });
  return NextResponse.json(result.output, { headers: { "Cache-Control": "no-store" } });
}
