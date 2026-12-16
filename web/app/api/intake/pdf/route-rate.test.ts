// The working-copy PDF route with the shared rate limit. The database and the document service are one fake fetch.
// Allowed: the PDF comes back. Refused: 429 'rate_limited', no-store, and the document service is never asked.
// A failing limit fails open. A bad request is refused before the limit is counted.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";
import { t } from "../../../../lib/i18n";
import { pdfErrorKey } from "../../../../lib/rate-limit/messages";
import { APP_SETTINGS } from "../../../../lib/config/app-settings";

// Invented values only.
const IP = "198.51.100.41";
const PDF_BYTES = new TextEncoder().encode("%PDF-1.7 fake");

function post(): Request {
  return new Request("https://app.example.test/api/intake/pdf", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": IP },
    body: JSON.stringify({ s1_1a_first_name: "Achieng", s8_advocate_surname: "Mwangi" }),
  });
}

/** `rate` answers hit_rate_limit; the document service always returns a small PDF. */
function services(rate: () => Response) {
  const fn = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async (url) => {
    if (url.endsWith("/rpc/hit_rate_limit")) return rate();
    if (url.endsWith("/help-form/pdf")) return new Response(PDF_BYTES, { status: 200 });
    throw new Error(`unexpected call ${url}`);
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}
const calledFor = (fn: ReturnType<typeof services>, end: string) => fn.mock.calls.filter((c) => String(c[0]).endsWith(end)).length;

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.example.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-service-key");
  vi.stubEnv("RATE_LIMIT_SECRET", "y".repeat(40));
  vi.stubEnv("DOCSVC_URL", "https://docsvc.example.test");
  vi.stubEnv("DOCSVC_SHARED_SECRET", "test-docsvc-secret");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("POST /api/intake/pdf with the shared rate limit", () => {
  it("allowed: counts the IP address (hashed) once with the PDF limit, then returns the PDF", async () => {
    const fn = services(() => new Response("true", { status: 200 }));
    const res = await POST(post());
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(calledFor(fn, "/rpc/hit_rate_limit")).toBe(1);
    expect(calledFor(fn, "/help-form/pdf")).toBe(1);
    const rateBody = JSON.parse(String(fn.mock.calls.find((c) => String(c[0]).endsWith("/rpc/hit_rate_limit"))![1]!.body));
    expect(rateBody.p_key.startsWith("intake_pdf_ip:")).toBe(true);
    expect(rateBody.p_limit).toBe(APP_SETTINGS.intakePdfsPerIp);
    expect(JSON.stringify(rateBody)).not.toContain(IP);
  });

  it("refused: 429 rate_limited, no-store, and the document service is never asked", async () => {
    const fn = services(() => new Response("false", { status: 200 }));
    const res = await POST(post());
    expect(res.status).toBe(429);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ error: { code: "rate_limited" } });
    expect(calledFor(fn, "/help-form/pdf")).toBe(0);
  });

  it("fails open: a failing rate-limit call still returns the PDF, with one codes-only line", async () => {
    const fn = services(() => new Response(JSON.stringify({ code: "XX000" }), { status: 500 }));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const res = await POST(post());
    expect(res.status).toBe(200);
    expect(calledFor(fn, "/help-form/pdf")).toBe(1);
    expect(warn.mock.calls).toEqual([["rate limit: check failed, request allowed (intake_pdf_ip; http_500)"]]);
  });

  it("a bad request is refused before the limit is counted", async () => {
    const fn = services(() => new Response("false", { status: 200 }));
    const res = await POST(new Request("https://app.example.test/api/intake/pdf", { method: "POST", body: "not json" }));
    expect(res.status).toBe(400);
    expect(fn).not.toHaveBeenCalled();
  });
});

describe("the words the intake page shows when the PDF does not come", () => {
  for (const lang of ["en", "sw"] as const) {
    it(`a 429 shows the wait words (${lang})`, () => {
      expect(t(lang, pdfErrorKey(429))).toBe(
        lang === "en"
          ? "Too many tries. Wait a few minutes and try again."
          : "Umejaribu mara nyingi. Subiri dakika chache ujaribu tena.",
      );
    });
    it(`any other failure keeps the old words (${lang})`, () => {
      for (const status of [0, 400, 503]) expect(pdfErrorKey(status)).toBe("intake.pdfError");
      expect(t(lang, pdfErrorKey(503))).toBe(t(lang, "intake.pdfError"));
    });
  }
});

describe("the PDF limit is an app setting", () => {
  it("is 20 per IP address in the shared window", () => {
    expect(APP_SETTINGS.intakePdfsPerIp).toBe(20);
    expect(APP_SETTINGS.rateLimitWindowMinutes).toBe(15);
  });
});
