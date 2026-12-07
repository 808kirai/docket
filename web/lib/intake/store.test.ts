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
  idEncrypted: "0102030405",
  respondentName: "Juma Otieno",
  form: { s1_1a_surname: "Kamau", app_consent_given: true, decl_signed: true, decl_date: "2026-12-07" },
};

function scripted(response: () => Response) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return response();
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("saving a record", () => {
  it("is not configured without the project URL or the service key", async () => {
    expect(await saveRecord(ROW, {}, scripted(() => json({})).fetchImpl)).toEqual({ ok: false, why: "not_configured" });
  });

  it("makes one call, to create_case, and returns the reference and PIN", async () => {
    const { fetchImpl, calls } = scripted(() => json({ case_id: "22222222-2222-4222-8222-222222222222", file_ref: "ACC/2026/000001", tracking_pin: "123456" }));
    const result = await saveRecord(ROW, ENV, fetchImpl);
    expect(result).toEqual({ ok: true, fileRef: "ACC/2026/000001", trackingPin: "123456" });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("https://project.example.test/rest/v1/rpc/create_case");
  });

  it("sends the complainant with the ID encrypted, and the record without the ID", async () => {
    const { fetchImpl, calls } = scripted(() => json({ file_ref: "ACC/2026/000002", tracking_pin: "654321" }));
    await saveRecord(ROW, ENV, fetchImpl);
    const body = JSON.parse(String(calls[0]!.init.body));
    expect(body.p_complainant).toMatchObject({ name: "Wanjiru Kamau", id_number_encrypted: "0102030405", county: "Nakuru" });
    expect(body.p_help_form).toEqual(ROW.form);
    expect(body.p_respondent_type).toBe("advocate");
    expect(body.p_channel).toBe("web");
    expect(String(calls[0]!.init.body)).not.toContain("12345678");
  });

  it("sends the service key only in the headers, never in the body", async () => {
    const { fetchImpl, calls } = scripted(() => json({ file_ref: "ACC/2026/000003", tracking_pin: "000111" }));
    await saveRecord(ROW, ENV, fetchImpl);
    expect(String(calls[0]!.init.body)).not.toContain("test-service-key");
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe("Bearer test-service-key");
  });

  it("returns unavailable when the call fails, with no text from the service", async () => {
    const { fetchImpl } = scripted(() => new Response("SECRETVALUE", { status: 500 }));
    expect(await saveRecord(ROW, ENV, fetchImpl)).toEqual({ ok: false, why: "unavailable" });
  });

  it("sends acting_for_other as true when the complaint is made for someone else (R18)", async () => {
    const { fetchImpl, calls } = scripted(() => json({ file_ref: "ACC/2026/000005", tracking_pin: "222333" }));
    await saveRecord({ ...ROW, actingForOther: true }, ENV, fetchImpl);
    const body = JSON.parse(String(calls[0]!.init.body));
    expect(body.p_complainant.acting_for_other).toBe(true);
  });

  it("returns unavailable when create_case gives no reference or PIN", async () => {
    const { fetchImpl } = scripted(() => json({ file_ref: "ACC/2026/000004" }));
    expect(await saveRecord(ROW, ENV, fetchImpl)).toEqual({ ok: false, why: "unavailable" });
  });
});
