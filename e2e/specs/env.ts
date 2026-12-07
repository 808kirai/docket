// Credentials come from the environment (web/.env.local, read by support/load-env.ts) and the setup step's fixtures.
// A spec that needs them skips, with the reason, when they are not set, so it can never pass by not running.
// Nothing here prints a value.
import { test } from "@playwright/test";
import { readFixtures, type Fixtures } from "../support/fixtures";

export function requireEnv(...names: string[]): Record<string, string> {
  const missing = names.filter((name) => !process.env[name]);
  if (missing.length > 0) {
    test.skip(true, `Not run: ${missing.join(", ")} not set. Put DEMO_USER_PASSWORD in web/.env.local (see e2e/README.md).`);
  }
  return Object.fromEntries(names.map((name) => [name, process.env[name] as string]));
}

export function requireFixture(name: keyof Fixtures, seedHint: string): string {
  const value = readFixtures()[name];
  if (!value) test.skip(true, `Not run: the setup step did not make ${name}. Run ${seedHint} first, then make e2e.`);
  return value as string;
}
