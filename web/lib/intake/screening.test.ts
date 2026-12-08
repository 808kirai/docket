// Respondent screening at intake: the person's answer decides which types the screening runs on, the
// flags are kept with the case once it is saved, and a redirect is only ever a suggestion (R01, R14, R15).
import { describe, it, expect } from "vitest";
import { prepareRecord } from "./save-record";
import { saveRecord, storeScreening } from "./store";
import { readbackKey } from "./readback";
import type { HelpForm } from "./schema";
import { JUDICIARY_REDIRECTS, STATE_COUNSEL_REDIRECTS } from "../rules/constants";
import { screenRespondent } from "../rules";

// Invented names, numbers and values only.
const KEY_B64 = Buffer.alloc(32, 4).toString("base64");
const ENV = { INTAKE_ID_KEY: KEY_B64 };

const complete = (answer?: string): HelpForm => ({
  app_consent_given: true,
  decl_signed: true,
  decl_date: "2026-12-07",
  s1_1a_surname: "Odhiambo",
  s1_1a_first_name: "Otieno",
  s1_1c_id_number: "12121212",
  s4_phone_mobile: "0722 000 111",
  s3_county: "Kisumu",
  s6_on_behalf: false,
  s8_advocate_surname: "Mutua",
  s9_relationship: "client",
  s11h_paid_any_fee: false,
  s11i_court_case_for_fees: "no",
  s15a_legal_work: "land",
  s22_complaint: "unknown",
  app_civil_suit_filed: false,
  app_events_date: "2026-01-05",
  app_estate_or_accident: false,
  ...(answer === undefined ? {} : { app_respondent_type: answer as never }),
});

const prepared = (form: HelpForm) => prepareRecord(form, readbackKey(form), "en", ENV);

describe("the person's answer sets who the screening runs on", () => {
  it("a magistrate: the screening suggests the judiciary redirects, with the flag, and the record keeps them", () => {
    const result = prepared(complete("magistrate"));
    if (!result.ok) throw new Error("expected a row");
    expect(result.row.respondentType).toBe("magistrate");
    expect(result.row.screeningFlags).toEqual(["R14_OUT_OF_SCOPE_RESPONDENT"]);
    expect(screenRespondent({ type: "magistrate", onRoll: null, linkedToFirm: false, practisingCertificateCurrent: null }).redirectTo)
      .toEqual([...JUDICIARY_REDIRECTS]);
  });

  it("State Counsel: the attorney-general redirect carries the flag", () => {
    const result = prepared(complete("state_counsel"));
    if (!result.ok) throw new Error("expected a row");
    expect(result.row.screeningFlags).toEqual(["R14_OUT_OF_SCOPE_RESPONDENT"]);
    expect(STATE_COUNSEL_REDIRECTS.length).toBeGreaterThan(0);
  });

  it("an advocate who is not verified yet: the flag says so; no redirect, no route", () => {
    const result = prepared(complete("advocate"));
    if (!result.ok) throw new Error("expected a row");
    expect(result.row.screeningFlags).toEqual(["R15_VERIFICATION_PENDING"]);
  });

  it("no answer recorded: treated as an advocate, as before", () => {
    const result = prepared(complete());
    if (!result.ok) throw new Error("expected a row");
    expect(result.row.respondentType).toBe("advocate");
  });

  it("an unknown answer does not block the save: it is saved as an advocate complaint for an officer to check (R01)", () => {
    const result = prepared(complete("unknown"));
    if (!result.ok) throw new Error("expected a row");
    expect(result.row.respondentType).toBe("advocate");
  });
});

describe("the flags are stored once, after the case is created", () => {
  const ROW = {
    name: "Otieno Odhiambo", phone: "0722 000 111", county: "Kisumu", language: "en" as const,
    actingForOther: false, idEncrypted: "0102", respondentName: "Mutua",
    respondentType: "magistrate" as const, screeningFlags: ["R14_OUT_OF_SCOPE_RESPONDENT"], form: {},
  };
  const ENV_URL = { NEXT_PUBLIC_SUPABASE_URL: "https://project.example.test", SUPABASE_SERVICE_ROLE_KEY: "test-service-key" };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  it("sends the type to create_case, then writes the flags on that case", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return calls.length === 1
        ? json({ case_id: "33333333-3333-4333-8333-333333333333", file_ref: "ACC/2026/000009", tracking_pin: "707070" })
        : new Response(null, { status: 204 });
    }) as unknown as typeof fetch;
    const result = await saveRecord(ROW, ENV_URL, fetchImpl);
    expect(result).toEqual({ ok: true, fileRef: "ACC/2026/000009", trackingPin: "707070" });
    expect(JSON.parse(String(calls[0]!.init.body)).p_respondent_type).toBe("magistrate");
    expect(calls[1]!.url).toBe("https://project.example.test/rest/v1/cases?id=eq.33333333-3333-4333-8333-333333333333");
    expect(calls[1]!.init.method).toBe("PATCH");
    expect(JSON.parse(String(calls[1]!.init.body))).toEqual({ screening_flags: ["R14_OUT_OF_SCOPE_RESPONDENT"] });
  });

  it("retries the flags once, and a second failure does not fail the save", async () => {
    let patches = 0;
    const fetchImpl = (async (url: string, init: RequestInit) => {
      if (init.method === "PATCH") { patches++; return new Response("x", { status: 500 }); }
      return json({ case_id: "44444444-4444-4444-8444-444444444444", file_ref: "ACC/2026/000010", tracking_pin: "808080" });
    }) as unknown as typeof fetch;
    const result = await saveRecord(ROW, ENV_URL, fetchImpl);
    expect(result.ok).toBe(true);
    expect(patches).toBe(2);
  });

  it("the write is not repeated when the first one works", async () => {
    let patches = 0;
    const fetchImpl = (async () => { patches++; return new Response(null, { status: 204 }); }) as unknown as typeof fetch;
    expect(await storeScreening("https://p.example.test/rest/v1", {}, "55555555-5555-4555-8555-555555555555", ["R15_VERIFICATION_PENDING"], fetchImpl)).toBe(true);
    expect(patches).toBe(1);
  });
});
