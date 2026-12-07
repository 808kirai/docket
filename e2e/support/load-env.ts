// Reads web/.env.local the way db/lib/hosted.ts does, so the only value a person supplies is DEMO_USER_PASSWORD.
// Values already in the environment win. The seeded demo emails are the defaults. Nothing here prints a value.
import { existsSync } from "node:fs";
import path from "node:path";

const ENV_FILE = path.resolve(__dirname, "..", "..", "web", ".env.local");
const OFFICER_EMAIL = "achieng@docket.example";
const SENIOR_EMAIL = "kamau@docket.example";

function setIfUnset(name: string, value: string | undefined): void {
  if (!process.env[name] && value) process.env[name] = value;
}

export function loadE2eEnv(): void {
  if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);
  const password = process.env.DEMO_USER_PASSWORD;
  setIfUnset("E2E_OFFICER_EMAIL", OFFICER_EMAIL);
  setIfUnset("E2E_SENIOR_EMAIL", SENIOR_EMAIL);
  setIfUnset("E2E_OFFICER_PASSWORD", password);
  setIfUnset("E2E_SENIOR_PASSWORD", password);
}
