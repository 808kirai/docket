import { describe, it, expect } from "vitest";
import { saveRecord } from "./store";
import type { SavedRow } from "./save-record";

// Invented values only.
const ENV = { NEXT_PUBLIC_SUPABASE_URL: "https://project.example.test", SUPABASE_SERVICE_ROLE_KEY: "test-service-key" };
const ROW: SavedRow = {
  name: "Wanjiru Kamau",
  phone: "0700 000 000",
  county: "Nakuru",
  language: "en",
  actingForOther: false,
  idEncrypted: "\\x0102030405",
  respondentName: "Juma Otieno",
  form: { s1_1a_surname: "Kamau", app_consent_given: true, decl_signed: true, decl_date: "2026-12-07" },
};

type Call = { url: string; init: RequestInit };

function scripted(responses: (() => Response)[]) {
  const calls: Call[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const next = responses[calls.length - 1];
    if (!next) throw new Error("unexpected call");
    return next();
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("saving a record", () => {
  it("is not configured without the project URL or the service key", async () => {
    expect(await saveRecord(ROW, {}, scripted([]).fetchImpl)).toEqual({ ok: false, why: "not_configured" });
  });

  it("inserts the complainant, then calls create_case with the record, and returns the reference and PIN", async () => {
    const { fetchImpl, calls } = scripted([
      () => json([{ id: "11111111-1111-4111-8111-111111111111" }], 201),
      () => json({ case_id: "22222222-2222-4222-8222-222222222222", file_ref: "ACC/2026/000001", tracking_pin: "123456" }),
    ]);
    const result = await saveRecord(ROW, ENV, fetchImpl);
    expect(result).toEqual({ ok: true, fileRef: "ACC/2026/000001", trackingPin: "123456" });
    expect(calls[0]!.url).toBe("https://project.example.test/rest/v1/complainants");
    expect(calls[1]!.url).toBe("https://project.example.test/rest/v1/rpc/create_case");
  });

  it("sends the complainant's ID only encrypted, and the record without it", async () => {
    const { fetchImpl, calls } = scripted([
      () => json([{ id: "11111111-1111-4111-8111-111111111111" }], 201),
      () => json({ file_ref: "ACC/2026/000002", tracking_pin: "654321" }),
    ]);
    await saveRecord({ ...ROW, form: { ...ROW.form } }, ENV, fetchImpl);
    const sent = calls.map((c) => String(c.init.body)).join("\n");
    expect(JSON.parse(String(calls[0]!.init.body))).toMatchObject({ id_number_encrypted: "\\x0102030405" });
    expect(sent).not.toContain("12345678");
    expect(JSON.parse(String(calls[1]!.init.body))).toMatchObject({
      p_complainant_id: "11111111-1111-4111-8111-111111111111",
      p_channel: "web",
      p_respondent_type: "advocate",
      p_help_form: ROW.form,
    });
  });

  it("sends the service key only in the headers, never in the body", async () => {
    const { fetchImpl, calls } = scripted([
      () => json([{ id: "11111111-1111-4111-8111-111111111111" }], 201),
      () => json({ file_ref: "ACC/2026/000003", tracking_pin: "000111" }),
    ]);
    await saveRecord(ROW, ENV, fetchImpl);
    for (const call of calls) {
      expect(String(call.init.body)).not.toContain("test-service-key");
      expect((call.init.headers as Record<string, string>).Authorization).toBe("Bearer test-service-key");
    }
  });

  it("returns unavailable when a call fails, with no text from the service", async () => {
    const { fetchImpl } = scripted([() => new Response("SECRETVALUE", { status: 500 })]);
    expect(await saveRecord(ROW, ENV, fetchImpl)).toEqual({ ok: false, why: "unavailable" });
  });

  it("returns unavailable when the complainant comes back without an id, and does not call create_case", async () => {
    const { fetchImpl, calls } = scripted([() => json([], 201)]);
    expect(await saveRecord(ROW, ENV, fetchImpl)).toEqual({ ok: false, why: "unavailable" });
    expect(calls).toHaveLength(1);
  });

  it("returns unavailable when create_case gives no reference or PIN", async () => {
    const { fetchImpl } = scripted([
      () => json([{ id: "11111111-1111-4111-8111-111111111111" }], 201),
      () => json({ file_ref: "ACC/2026/000004" }),
    ]);
    expect(await saveRecord(ROW, ENV, fetchImpl)).toEqual({ ok: false, why: "unavailable" });
  });
});
