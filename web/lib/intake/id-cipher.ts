// The complainant's ID number is stored encrypted (complainants.id_number_encrypted, plan.md). AES-256-GCM,
// a fresh random 12-byte IV for each value, and the tag checked on every read. The key is one
// 32-byte value, base64, in INTAKE_ID_KEY. It is never logged and never sent to a model.
// Server only: this module imports node:crypto.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const IV_BYTES = 12;
const TAG_BYTES = 16;

export type CipherResult = { ok: true; hex: string } | { ok: false; why: "not_configured" };

/** The key from the environment: exactly 32 bytes, base64. Null when missing or the wrong size. */
export function idKey(env: Record<string, string | undefined> = process.env): Buffer | null {
  const raw = env.INTAKE_ID_KEY;
  if (!raw) return null;
  const key = Buffer.from(raw, "base64");
  return key.length === 32 ? key : null;
}

/** The ciphertext as plain hex: IV, then tag, then the encrypted bytes. The database decodes it as hex. */
export function encryptIdNumber(idNumber: string, key: Buffer): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([cipher.update(idNumber, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("hex");
}

/** Reads a value written by encryptIdNumber. Throws if the key is wrong or the value was changed. */
export function decryptIdNumber(hex: string, key: Buffer): string {
  const bytes = Buffer.from(hex, "hex");
  const iv = bytes.subarray(0, IV_BYTES);
  const tag = bytes.subarray(IV_BYTES, IV_BYTES + TAG_BYTES);
  const body = bytes.subarray(IV_BYTES + TAG_BYTES);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]).toString("utf8");
}

/** Encrypts when the key is configured; otherwise says so, without saying anything about the value. */
export function encryptWithEnv(idNumber: string, env: Record<string, string | undefined> = process.env): CipherResult {
  const key = idKey(env);
  if (!key) return { ok: false, why: "not_configured" };
  return { ok: true, hex: encryptIdNumber(idNumber, key) };
}
