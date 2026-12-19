import { describe, it, expect } from "vitest";
import { MAX_BODY_BYTES, pdfRequestSchema, readJson, turnRequestSchema } from "./api";

// Invented text only.
const post = (body: string) => new Request("http://localhost/api/intake/turn", { method: "POST", body });

describe("intake request bodies", () => {
  it("reads valid JSON", async () => {
    expect(await readJson(post('{"a":1}'))).toEqual({ ok: true, value: { a: 1 } });
  });

  it("refuses text that is not JSON with 400", async () => {
    expect(await readJson(post("{not json"))).toEqual({ ok: false, status: 400 });
  });

  it("refuses a body over the limit with 413, before parsing it", async () => {
    const big = `"${"x".repeat(MAX_BODY_BYTES)}"`;
    expect(await readJson(post(big))).toEqual({ ok: false, status: 413 });
  });

  it("stops a chunked body at the limit without reading the rest", async () => {
    const chunk = new Uint8Array(16 * 1024).fill(0x20);
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += 1;
        if (sent > 1000) controller.close(); // far past the limit: a reader that never stops would read all of it
        else controller.enqueue(chunk);
      },
    });
    const request = new Request("http://localhost/api/intake/turn", { method: "POST", body, duplex: "half" } as RequestInit);
    expect(await readJson(request)).toEqual({ ok: false, status: 413 });
    expect(sent).toBeLessThan(20);
  });

  it("refuses a declared length over the limit with 413 before reading", async () => {
    const request = new Request("http://localhost/api/intake/turn", {
      method: "POST",
      body: "{}",
      headers: { "content-length": String(MAX_BODY_BYTES + 1) },
    });
    expect(await readJson(request)).toEqual({ ok: false, status: 413 });
  });

  it("reads JSON that holds text outside ASCII", async () => {
    expect(await readJson(post('{"name":"Wanjiků"}'))).toEqual({ ok: true, value: { name: "Wanjiků" } });
  });

  it("needs a scope and person text for a turn, and trims the text", () => {
    const ok = turnRequestSchema.safeParse({ scope: "s1", personText: "  hello  ", form: {} });
    expect(ok.success).toBe(true);
    if (ok.success) expect(ok.data.personText).toBe("hello");
    expect(turnRequestSchema.safeParse({ scope: "", personText: "x", form: {} }).success).toBe(false);
    expect(turnRequestSchema.safeParse({ scope: "s1", personText: "   ", form: {} }).success).toBe(false);
    expect(turnRequestSchema.safeParse({ scope: "s".repeat(65), personText: "x", form: {} }).success).toBe(false);
  });

  it("rejects a form whose money is typed text rather than integer cents", () => {
    expect(pdfRequestSchema.safeParse({ s11h_i_amount_paid: "45,000" }).success).toBe(false);
    expect(pdfRequestSchema.safeParse({ s11h_i_amount_paid: 4_500_000 }).success).toBe(true);
  });

  it("drops keys that are not fields", () => {
    const parsed = pdfRequestSchema.parse({ s1_1a_surname: "Achieng", nope: "x" });
    expect(parsed).toEqual({ s1_1a_surname: "Achieng" });
  });
});
