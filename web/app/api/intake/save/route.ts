// Saves a checked complaint record and returns its file reference and tracking PIN. The PIN is shown
// to the person once, in this response; it is never logged and never stored in clear.
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJson } from "../../../../lib/intake/api";
import { helpFormSchema } from "../../../../lib/intake/schema";
import { prepareRecord } from "../../../../lib/intake/save-record";
import { saveRecord } from "../../../../lib/intake/store";
import { RATE_LIMITED_CODE } from "../../../../lib/rate-limit/messages";
import { allowRequest, clientIp } from "../../../../lib/rate-limit/shared";

const saveRequestSchema = z.object({
  form: helpFormSchema,
  confirmedKey: z.string().max(20000).nullable(),
  lang: z.enum(["en", "sw"]),
});

const NO_STORE = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  const body = await readJson(request);
  if (!body.ok) return NextResponse.json({ error: { code: "bad_request" } }, { status: body.status, headers: NO_STORE });
  const parsed = saveRequestSchema.safeParse(body.value);
  if (!parsed.success) return NextResponse.json({ error: { code: "bad_request" } }, { status: 400, headers: NO_STORE });
  // Saves per IP address, counted by every server instance (fails open if the database cannot be asked).
  if (!(await allowRequest([{ kind: "intake_save_ip", value: clientIp(request.headers) }]))) {
    return NextResponse.json({ error: { code: RATE_LIMITED_CODE } }, { status: 429, headers: NO_STORE });
  }

  const prepared = prepareRecord(parsed.data.form, parsed.data.confirmedKey, parsed.data.lang);
  if (!prepared.ok) {
    if ("blocks" in prepared) {
      return NextResponse.json({ error: { code: "not_ready", blocks: prepared.blocks } }, { status: 409, headers: NO_STORE });
    }
    return NextResponse.json({ error: { code: prepared.why } }, { status: 503, headers: NO_STORE });
  }

  const saved = await saveRecord(prepared.row);
  if (!saved.ok) return NextResponse.json({ error: { code: saved.why } }, { status: 503, headers: NO_STORE });
  return NextResponse.json({ fileRef: saved.fileRef, trackingPin: saved.trackingPin }, { headers: NO_STORE });
}
