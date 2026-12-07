// The save route: checks, the 409 and 503 answers, the no-store header, and the PIN never logged.
// The database is a fake fetch; the environment is set per test.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";
import { MAX_BODY_BYTES } from "../../../../lib/intake/api";
import { readbackKey } from "../../../../lib/intake/readback";
import type { HelpForm } from "../../../../lib/intake/schema";

// Invented names, numbers and values only.
const KEY_B64 = Buffer.alloc(32, 5).toString("base64");
const PIN = "482915";
const FILE_REF = "ACC/2026/000777";
const URL_BASE = "https://app.example.test/api/intake/save";

const complete = (): HelpForm => ({
  app_consent_given: true,
  decl_signed: true,
  decl_date: "2026-12-07",
  s1_1a_first_name: "Akinyi",
  s1_1a_surname: "Odhiambo",
  s1_1c_id_number: "87654321",
  s4_phone_mobile: "0711 222 333",
  s3_county: "Kisumu",
  s6_on_behalf: false,
  s8_advocate_surname: "Mwangi",
  s9_relationship: "client",
  s11h_paid_any_fee: false,
  s11i_court_case_for_fees: "no",
  s15a_legal_work: "conveyancing",
  s22_complaint: "unknown",
  app_civil_suit_filed: false,
  app_events_date: "2026-01-05",
  app_estate_or_accident: false,
});

function post(body: unknown, raw?: string): Request {
  return new Request(URL_BASE, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: raw ?? JSON.stringify(body),
  });
}

function validBody(form: HelpForm = complete()) {
  return { form, confirmedKey: readbackKey(form), lang: "en" };
}

const database = () =>
  vi.fn(async () => new Response(JSON.stringify({ file_ref: FILE_REF, tracking_pin: PIN }), { status: 200 }));

beforeEach(() => {
  vi.stubEnv("INTAKE_ID_KEY", KEY_B64);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.example.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-service-key");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("POST /api/intake/save: success", () => {
  it("returns the file reference and PIN, no-store, and makes one create_case call", async () => {
    const fetchFn = database();
    vi.stubGlobal("fetch", fetchFn);
    const res = await POST(post(validBody()));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ fileRef: FILE_REF, trackingPin: PIN });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("never writes the PIN to the console", async () => {
    vi.stubGlobal("fetch", database());
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m));
    await POST(post(validBody()));
    for (const spy of spies) {
      for (const call of spy.mock.calls) expect(JSON.stringify(call)).not.toContain(PIN);
    }
  });
});

describe("POST /api/intake/save: not ready (409)", () => {
  it.each([
    ["no_consent", (f: HelpForm) => ({ ...f, app_consent_given: undefined })],
    ["missing_fields", (f: HelpForm) => ({ ...f, s1_1a_surname: undefined })],
    ["no_declaration", (f: HelpForm) => ({ ...f, decl_signed: undefined })],
    ["no_declaration", (f: HelpForm) => ({ ...f, decl_signed: false })],
    ["no_declaration", (f: HelpForm) => ({ ...f, decl_date: undefined })],
  ])("blocks with %s and gives no PIN", async (code, change) => {
    const fetchFn = database();
    vi.stubGlobal("fetch", fetchFn);
    const form = change(complete());
    const res = await POST(post({ form, confirmedKey: readbackKey(form), lang: "en" }));
    expect(res.status).toBe(409);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = await res.json();
    expect(body.error.code).toBe("not_ready");
    expect(body.error.blocks).toContain(code);
    expect(JSON.stringify(body)).not.toContain("trackingPin");
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("refuses a declaration date that is not a real calendar date as a bad shape (400), with no PIN", async () => {
    const fetchFn = database();
    vi.stubGlobal("fetch", fetchFn);
    const form = { ...complete(), decl_date: "2026-02-31" };
    const res = await POST(post({ form, confirmedKey: readbackKey(form), lang: "en" }));
    expect(res.status).toBe(400);
    expect(JSON.stringify(await res.json())).not.toContain("trackingPin");
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("blocks when the confirmation is missing or does not match the form now", async () => {
    vi.stubGlobal("fetch", database());
    const form = complete();
    const none = await POST(post({ form, confirmedKey: null, lang: "en" }));
    expect((await none.json()).error.blocks).toContain("not_confirmed");
    const stale = await POST(post({ form: { ...form, s1_1a_surname: "Mutua" }, confirmedKey: readbackKey(form), lang: "en" }));
    expect(stale.status).toBe(409);
    expect((await stale.json()).error.blocks).toContain("not_confirmed");
  });
});

describe("POST /api/intake/save: the server cannot save the ID number", () => {
  it("answers not_configured (503) when the ID key is empty and an ID was given", async () => {
    vi.stubEnv("INTAKE_ID_KEY", "");
    const fetchFn = database();
    vi.stubGlobal("fetch", fetchFn);
    const res = await POST(post(validBody()));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: { code: "not_configured" } });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("answers unavailable (503) without text from the service when the database fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("SECRETVALUE", { status: 500 })));
    const res = await POST(post(validBody()));
    expect(res.status).toBe(503);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ error: { code: "unavailable" } });
    expect(text).not.toContain("SECRETVALUE");
  });
});

describe("POST /api/intake/save: bad requests (400, 413)", () => {
  it("refuses text that is not JSON", async () => {
    const res = await POST(post(undefined, "{not json"));
    expect(res.status).toBe(400);
  });

  it("refuses a body over the limit, before reading it as a record", async () => {
    const res = await POST(post(undefined, `"${"x".repeat(MAX_BODY_BYTES)}"`));
    expect(res.status).toBe(413);
  });

  it("refuses a bad shape: an unknown language, a missing form, a non-string confirmation", async () => {
    vi.stubGlobal("fetch", database());
    expect((await POST(post({ ...validBody(), lang: "fr" }))).status).toBe(400);
    expect((await POST(post({ confirmedKey: null, lang: "en" }))).status).toBe(400);
    expect((await POST(post({ ...validBody(), confirmedKey: 12 }))).status).toBe(400);
  });
});
