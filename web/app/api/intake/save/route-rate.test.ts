// The save route with the shared rate limit. The database is a fake fetch that answers hit_rate_limit and
// create_case. Allowed saves, refused gives 429 'rate_limited' and saves nothing, a failing limit fails open.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";
import { t } from "../../../../lib/i18n";
import { saveErrorKey } from "../../../../lib/rate-limit/messages";
import { readbackKey } from "../../../../lib/intake/readback";
import type { HelpForm } from "../../../../lib/intake/schema";

// Invented names, numbers and values only.
const KEY_B64 = Buffer.alloc(32, 7).toString("base64");
const PIN = "604213";
const FILE_REF = "ACC/2026/000888";
const IP = "198.51.100.23";

const complete = (): HelpForm => ({
  app_consent_given: true,
  decl_signed: true,
  decl_date: "2026-12-07",
  s1_1a_first_name: "Wanjiru",
  s1_1a_surname: "Kamau",
  s1_1c_id_number: "12345678",
  s4_phone_mobile: "0722 333 444",
  s3_county: "Nakuru",
  s6_on_behalf: false,
  s8_advocate_surname: "Otieno",
  s9_relationship: "client",
  s11h_paid_any_fee: false,
  s11i_court_case_for_fees: "no",
  s15a_legal_work: "conveyancing",
  s22_complaint: "unknown",
  app_civil_suit_filed: false,
  app_events_date: "2026-01-05",
  app_estate_or_accident: false,
});

function post(lang: "en" | "sw" = "en"): Request {
  const form = complete();
  return new Request("https://app.example.test/api/intake/save", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": IP },
    body: JSON.stringify({ form, confirmedKey: readbackKey(form), lang }),
  });
}

/** A fake database: `rate` answers hit_rate_limit; create_case always saves. */
function database(rate: () => Response) {
  const fn = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async (url) => {
    if (url.endsWith("/rpc/hit_rate_limit")) return rate();
    if (url.endsWith("/rpc/create_case")) return new Response(JSON.stringify({ file_ref: FILE_REF, tracking_pin: PIN }), { status: 200 });
    throw new Error(`unexpected call ${url}`);
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}
const calledFor = (fn: ReturnType<typeof database>, rpc: string) => fn.mock.calls.filter((c) => String(c[0]).endsWith(rpc)).length;

beforeEach(() => {
  vi.stubEnv("INTAKE_ID_KEY", KEY_B64);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.example.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-service-key");
  vi.stubEnv("RATE_LIMIT_SECRET", "z".repeat(40));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("POST /api/intake/save with the shared rate limit", () => {
  it("allowed: counts the IP address (hashed) once, then saves", async () => {
    const fn = database(() => new Response("true", { status: 200 }));
    const res = await POST(post());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ fileRef: FILE_REF, trackingPin: PIN });
    expect(calledFor(fn, "/rpc/hit_rate_limit")).toBe(1);
    expect(calledFor(fn, "/rpc/create_case")).toBe(1);
    const rateBody = String(fn.mock.calls.find((c) => String(c[0]).endsWith("/rpc/hit_rate_limit"))![1]!.body);
    expect(rateBody).toContain('"p_key":"intake_save_ip:');
    expect(rateBody).not.toContain(IP);
  });

  for (const lang of ["en", "sw"] as const) {
    it(`refused (${lang}): 429 rate_limited, no-store, nothing saved, and the form shows the wait words`, async () => {
      const fn = database(() => new Response("false", { status: 200 }));
      const res = await POST(post(lang));
      expect(res.status).toBe(429);
      expect(res.headers.get("cache-control")).toBe("no-store");
      const body = (await res.json()) as { error: { code: string } };
      expect(body).toEqual({ error: { code: "rate_limited" } });
      expect(calledFor(fn, "/rpc/create_case")).toBe(0);
      expect(t(lang, saveErrorKey(body.error.code))).toBe(
        lang === "en"
          ? "Too many tries. Wait a few minutes and try again."
          : "Umejaribu mara nyingi mno. Subiri dakika chache ujaribu tena.",
      );
    });
  }

  it("fails open: a failing rate-limit call still saves, with one codes-only line and no PIN logged", async () => {
    const fn = database(() => new Response(JSON.stringify({ code: "XX000" }), { status: 500 }));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const res = await POST(post());
    expect(res.status).toBe(200);
    expect(calledFor(fn, "/rpc/create_case")).toBe(1);
    expect(warn.mock.calls).toEqual([["rate limit: check failed, request allowed (intake_save_ip; http_500)"]]);
  });

  it("a bad request is refused before the limit is asked", async () => {
    const fn = database(() => new Response("false", { status: 200 }));
    const res = await POST(new Request("https://app.example.test/api/intake/save", { method: "POST", body: "{}" }));
    expect(res.status).toBe(400);
    expect(fn).not.toHaveBeenCalled();
  });
});
