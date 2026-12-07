import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { decryptIdNumber, encryptIdNumber, encryptWithEnv, idKey } from "./id-cipher";

// Invented values only.
const KEY = Buffer.alloc(32, 7);
const OTHER = Buffer.alloc(32, 9);
const KEY_B64 = KEY.toString("base64");

describe("ID number encryption", () => {
  it("reads back exactly what was written", () => {
    const hex = encryptIdNumber("12345678", KEY);
    expect(decryptIdNumber(hex, KEY)).toBe("12345678");
  });

  it("round-trips any text (property)", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 40 }), (id) => {
        expect(decryptIdNumber(encryptIdNumber(id, KEY), KEY)).toBe(id);
      }),
      { numRuns: 200 },
    );
  });

  it("never stores the plain number in the output", () => {
    const hex = encryptIdNumber("12345678", KEY);
    expect(hex).not.toContain("12345678");
    expect(Buffer.from(hex.slice(2), "hex").toString("utf8")).not.toContain("12345678");
  });

  it("gives a different value each time for the same number", () => {
    expect(encryptIdNumber("12345678", KEY)).not.toBe(encryptIdNumber("12345678", KEY));
  });

  it("refuses to read with the wrong key", () => {
    const hex = encryptIdNumber("12345678", KEY);
    expect(() => decryptIdNumber(hex, OTHER)).toThrow();
  });

  it("refuses a value that was changed after writing", () => {
    const hex = encryptIdNumber("12345678", KEY);
    const bytes = Buffer.from(hex.slice(2), "hex");
    bytes[bytes.length - 1] ^= 0x01;
    expect(() => decryptIdNumber(`\\x${bytes.toString("hex")}`, KEY)).toThrow();
  });

  it("refuses something that is not bytea hex", () => {
    expect(() => decryptIdNumber("12345678", KEY)).toThrow();
  });
});

describe("the key comes from the environment", () => {
  it("is read as 32 bytes of base64", () => {
    expect(idKey({ INTAKE_ID_KEY: KEY_B64 })?.equals(KEY)).toBe(true);
  });

  it("is missing, or the wrong size, when not set correctly", () => {
    expect(idKey({})).toBeNull();
    expect(idKey({ INTAKE_ID_KEY: "" })).toBeNull();
    expect(idKey({ INTAKE_ID_KEY: Buffer.alloc(16).toString("base64") })).toBeNull();
  });

  it("says not configured, and encrypts when configured", () => {
    expect(encryptWithEnv("12345678", {})).toEqual({ ok: false, why: "not_configured" });
    const done = encryptWithEnv("12345678", { INTAKE_ID_KEY: KEY_B64 });
    expect(done.ok).toBe(true);
    if (done.ok) expect(decryptIdNumber(done.hex, KEY)).toBe("12345678");
  });
});
