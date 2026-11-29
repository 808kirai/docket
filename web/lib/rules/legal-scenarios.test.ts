import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import scenarios from '../../../eval/data/legal-scenarios.json';
import * as rules from './index';

// Golden legal scenarios. Signed-off scenarios run on every build; unsigned ones are skipped.
// Release gate: REQUIRE_LEGAL_SIGNOFF=true npm test fails unless every scenario is signed off
// and docs/legal-rules.md is no longer marked DRAFT.
// Needs `resolveJsonModule` in tsconfig.json.
type Scenario = {
  id: string; call: string; input: unknown; extraArgs?: unknown[];
  expected: unknown; agree: boolean | null; review_note: string;
};
const all = scenarios as unknown as Scenario[];
const agreed = all.filter((s) => s.agree === true);
const REQUIRE_SIGNOFF = process.env.REQUIRE_LEGAL_SIGNOFF === 'true';
const fns = rules as unknown as Record<string, (...args: unknown[]) => unknown>;
const rulesFile = fileURLToPath(new URL('../../../docs/legal-rules.md', import.meta.url));

describe('golden legal scenarios', () => {
  it('every scenario calls a function that exists', () => {
    for (const s of all) expect(typeof fns[s.call], s.id).toBe('function');
  });
  it('scenario ids are unique', () => {
    expect(new Set(all.map((s) => s.id)).size).toBe(all.length);
  });
  it('every disagreement carries a note', () => {
    for (const s of all.filter((x) => x.agree === false)) {
      expect(s.review_note.trim().length, s.id).toBeGreaterThan(0);
    }
  });
  it.runIf(REQUIRE_SIGNOFF)('RELEASE GATE: every scenario is signed off', () => {
    expect(all.filter((s) => s.agree !== true).map((s) => s.id)).toEqual([]);
  });
  it.runIf(REQUIRE_SIGNOFF)('RELEASE GATE: legal-rules.md is signed off, not DRAFT', () => {
    const status = readFileSync(rulesFile, 'utf8').split(/\r?\n/).find((l) => l.startsWith('Status:')) ?? '';
    expect(status).not.toMatch(/DRAFT/);
  });
  if (agreed.length === 0) {
    it.skip('no signed-off scenarios yet', () => {});
  } else {
    it.each(agreed.map((s) => [s.id, s] as const))('%s', (_id, s) => {
      expect(fns[s.call](s.input, ...(s.extraArgs ?? []))).toEqual(s.expected);
    });
  }
});
