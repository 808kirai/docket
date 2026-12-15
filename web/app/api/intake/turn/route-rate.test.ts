// The intake chat route with the shared rate limit. The model call (intakeTurn) is a fake; the database is a fake
// fetch for hit_rate_limit. Allowed asks the model, refused gives 429 'rate_limited' without asking it, a failing
// limit fails open.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../../../lib/i18n";
import { turnErrorKey } from "../../../../lib/rate-limit/messages";
import { POST } from "./route";

const fake = vi.hoisted(() => ({ intakeTurn: vi.fn() }));
vi.mock("../../../../lib/intake/turn", () => ({ intakeTurn: fake.intakeTurn }));

// Invented values only.
const IP = "192.0.2.44";
const OUTPUT = { reply: "Asante. Ulimlipa wakili lini?", suggestions: [] };

function post(): Request {
  return new Request("https://app.example.test/api/intake/turn", {
    method: "POST",
    headers: { "content-type": "application/json", "x-real-ip": IP },
    body: JSON.stringify({ scope: "visit-1", personText: "My advocate kept the money from a land sale.", form: {} }),
  });
}

function rateDb(answer: () => Response) {
  const fn = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async (url) => {
    expect(url).toBe("https://project.example.test/rest/v1/rpc/hit_rate_limit");
    return answer();
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.example.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-service-key");
  vi.stubEnv("RATE_LIMIT_SECRET", "y".repeat(40));
  fake.intakeTurn.mockResolvedValue({ ok: true, output: OUTPUT });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("POST /api/intake/turn with the shared rate limit", () => {
  it("allowed: counts the IP address (hashed), then asks the model", async () => {
    const fn = rateDb(() => new Response("true", { status: 200 }));
    const res = await POST(post());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(OUTPUT);
    expect(fake.intakeTurn).toHaveBeenCalledTimes(1);
    const body = String(fn.mock.calls[0]![1]!.body);
    expect(body).toContain('"p_key":"intake_turn_ip:');
    expect(body).not.toContain(IP);
  });

  it("refused: 429 rate_limited, and the model is not asked", async () => {
    rateDb(() => new Response("false", { status: 200 }));
    const res = await POST(post());
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: { code: "rate_limited" } });
    expect(fake.intakeTurn).not.toHaveBeenCalled();
  });

  it("the chat shows the wait words for a 429, in English and Kiswahili", () => {
    expect(t("en", turnErrorKey(429))).toBe("Too many tries. Wait a few minutes and try again.");
    expect(t("sw", turnErrorKey(429))).toBe("Umejaribu mara nyingi mno. Subiri dakika chache ujaribu tena.");
  });

  it("fails open: a failing rate-limit call still asks the model, with one codes-only line", async () => {
    rateDb(() => { throw new TypeError("fetch failed"); });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const res = await POST(post());
    expect(res.status).toBe(200);
    expect(fake.intakeTurn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls).toEqual([["rate limit: check failed, request allowed (intake_turn_ip; network)"]]);
  });
});
