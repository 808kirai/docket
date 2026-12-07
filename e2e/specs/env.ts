// Credentials and seeded ids come from the environment only. A spec that needs them skips, with the reason,
// when they are not set, so it can never pass by not running. Nothing here prints a value.
import { test } from "@playwright/test";

export function requireEnv(...names: string[]): Record<string, string> {
  const missing = names.filter((name) => !process.env[name]);
  if (missing.length > 0) {
    test.skip(true, `Needs ${missing.join(", ")} in the environment (see e2e/README in the PR). Not run.`);
  }
  return Object.fromEntries(names.map((name) => [name, process.env[name] as string]));
}
