import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// The intake's ID-number key is listed in the repo-root .env.example, present and empty (the value is
// a secret and comes from the environment). A separate file from env-example.test.ts, which is unchanged.
const file = fileURLToPath(new URL("../../../.env.example", import.meta.url));
const line = readFileSync(file, "utf8").split(/\r?\n/).find((l) => /^INTAKE_ID_KEY=/.test(l));

describe(".env.example: the intake ID key", () => {
  it("is listed once", () => {
    expect(readFileSync(file, "utf8").match(/^INTAKE_ID_KEY=/gm)?.length).toBe(1);
  });
  it("has no value in the file", () => {
    expect(line).toBeDefined();
    const value = line!.split("=").slice(1).join("=").replace(/\s+#.*$/, "").trim();
    expect(value).toBe("");
  });
});
