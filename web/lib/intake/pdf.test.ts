import { describe, it, expect } from "vitest";
import { buildHelpFormPdf, pdfPayload } from "./pdf";

// Invented names and amounts only.
const ENV = { DOCSVC_URL: "https://docsvc.example.test/", DOCSVC_SHARED_SECRET: "test-secret-value" };
const PDF_BYTES = new TextEncoder().encode("%PDF-1.4 test");

function fakeFetch(response: () => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return response();
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

describe("working-copy PDF request", () => {
  it("is not configured without the URL or the secret", async () => {
    expect(await buildHelpFormPdf({}, { env: {} })).toEqual({ ok: false, why: "not_configured" });
    const onlyUrl = await buildHelpFormPdf({}, { env: { DOCSVC_URL: "https://x.example.test" } });
    expect(onlyUrl).toEqual({ ok: false, why: "not_configured" });
  });

  it("posts the record with the secret header to the help-form route", async () => {
    const { fetchImpl, calls } = fakeFetch(() => new Response(PDF_BYTES, { status: 200 }));
    const result = await buildHelpFormPdf({ s1_1a_surname: "Achieng" }, { env: ENV, fetchImpl });
    expect(result.ok).toBe(true);
    expect(calls[0].url).toBe("https://docsvc.example.test/help-form/pdf");
    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers["x-docsvc-secret"]).toBe(ENV.DOCSVC_SHARED_SECRET);
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ s1_1a_surname: "Achieng" });
  });

  it("returns the bytes only when they start like a PDF", async () => {
    const notPdf = fakeFetch(() => new Response("<html>", { status: 200 }));
    expect(await buildHelpFormPdf({}, { env: ENV, fetchImpl: notPdf.fetchImpl })).toEqual({
      ok: false,
      why: "unavailable",
    });
  });

  it("maps an error status or a network failure to unavailable, with no text from the service", async () => {
    const bad = fakeFetch(() => new Response("SECRETVALUE", { status: 422 }));
    expect(await buildHelpFormPdf({}, { env: ENV, fetchImpl: bad.fetchImpl })).toEqual({
      ok: false,
      why: "unavailable",
    });
    const down = fakeFetch(() => {
      throw new Error("connect refused");
    });
    expect(await buildHelpFormPdf({}, { env: ENV, fetchImpl: down.fetchImpl })).toEqual({
      ok: false,
      why: "unavailable",
    });
  });
});

describe("what goes to the document service", () => {
  it("keeps known fields and drops unknown keys and undefined values", () => {
    const payload = pdfPayload({
      s1_1a_surname: "Achieng",
      s6_on_behalf: false,
      not_a_field: "x",
      s22_complaint: undefined,
    } as never);
    expect(payload).toEqual({ s1_1a_surname: "Achieng", s6_on_behalf: false });
  });

  it("keeps money as integer cents", () => {
    expect(pdfPayload({ s11h_i_amount_paid: 4_500_000 })).toEqual({ s11h_i_amount_paid: 4_500_000 });
  });

  it("joins the two 7(a) app answers into the form field", () => {
    const payload = pdfPayload({ app_s7a_name: "Otieno Nyong'o", app_s7a_address: "P.O. Box 1, Kisumu" });
    expect(payload.s7a_other_person_name_address).toBe("Otieno Nyong'o, P.O. Box 1, Kisumu");
    expect(payload).not.toHaveProperty("app_s7a_name");
  });
});
