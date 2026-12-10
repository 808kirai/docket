// What the setup step (specs/prepare.setup.ts) makes for the persona flows: an advocate's reply link and a
// case with a drafted order. It is written to a file the specs read, so nobody pastes a path or a link.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

export const FIXTURES_FILE = path.resolve(__dirname, "..", ".state", "fixtures.json");

export interface Fixtures {
  /** The advocate's reply page, for example /respond/<token>. */
  respondPath?: string;
  /** The staff page of a case with a drafted order, for example /staff/cases/<id>. */
  draftCasePath?: string;
  /** The staff page of a case that has an advocate linked, for the verification panel, for example /staff/cases/<id>. */
  verifyCasePath?: string;
  /** Brian's advocate reply page (the seeded case ACC/2026/000001), for example /respond/<token>. */
  brianRespondPath?: string;
  /** Brian's staff case page, for example /staff/cases/<id>. */
  brianCasePath?: string;
}

export function readFixtures(): Fixtures {
  if (!existsSync(FIXTURES_FILE)) return {};
  return JSON.parse(readFileSync(FIXTURES_FILE, "utf8")) as Fixtures;
}
