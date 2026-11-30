import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Guards the repo-root .env.example: every variable the plan needs is listed,
// and no key, secret or token ever has a value in it (CLAUDE.md: secrets only in env vars).
const file = fileURLToPath(new URL("../../../.env.example", import.meta.url));
const entries = readFileSync(file, "utf8")
  .split(/\r?\n/)
  .filter((line) => /^[A-Z][A-Z0-9_]*=/.test(line))
  .map((line) => {
    const [name, ...rest] = line.split("=");
    return [name, rest.join("=").replace(/\s+#.*$/, "").trim()] as const;
  });
const vars = new Map(entries);

const REQUIRED = [
  "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY",
  "LLM_PROVIDER", "GEMINI_API_KEY", "GEMINI_MODEL", "OLLAMA_BASE_URL", "OLLAMA_MODEL",
  "BACKUP_LLM_API_KEY", "DOCSVC_URL", "DOCSVC_SHARED_SECRET", "AT_USERNAME", "AT_API_KEY",
  "AT_USSD_CODE", "MAGIC_LINK_SECRET", "DEMO_MODE", "DEMO_CLOCK_OFFSET_DAYS", "DEMO_USER_PASSWORD",
  "SUPABASE_DB_HOST", "SUPABASE_DB_USER", "SUPABASE_DB_PASSWORD",
];
const SECRET_NAME = /(_KEY|_SECRET|_TOKEN|PASSWORD)$/;

describe(".env.example", () => {
  it("lists every variable the plan needs", () => {
    for (const name of REQUIRED) expect(vars.has(name), name).toBe(true);
  });
  it("lists each variable once", () => {
    expect(entries.length).toBe(vars.size);
  });
  it("leaves every key, secret and token empty", () => {
    const secrets = [...vars].filter(([name]) => SECRET_NAME.test(name));
    expect(secrets.length).toBeGreaterThan(0);
    for (const [name, value] of secrets) expect(value, name).toBe("");
  });
});
