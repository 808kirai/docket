import { describe, it, expect } from 'vitest';
import scenarios from '../../../eval/data/legal-scenarios.json';
import * as rules from './index';

// Golden scenarios checked by the law student. Unsigned scenarios are skipped, so CI stays green.
// Release gate: REQUIRE_LEGAL_SIGNOFF=true npm test fails unless every scenario is signed off.
// Needs `resolveJsonModule` in tsconfig.json.
type Scenario = {
  id: string; call: string; input: unknown; extraArgs?: unknown[];
  expected: unknown; agree: boolean | null; law_student_note: string;
};
const all = scenarios as unknown as Scenario[];
const agreed = all.filter((s) => s.agree === true);
const REQUIRE_SIGNOFF = process.env.REQUIRE_LEGAL_SIGNOFF === 'true';
const fns = rules as unknown as Record<string, (...args: unknown[]) => unknown>;

describe('law-student golden scenarios', () => {
  it('every scenario calls a function that exists', () => {
    for (const s of all) expect(typeof fns[s.call], s.id).toBe('function');
  });
  it('scenario ids are unique', () => {
    expect(new Set(all.map((s) => s.id)).size).toBe(all.length);
  });
  it('every disagreement carries a note', () => {
    for (const s of all.filter((x) => x.agree === false)) {
      expect(s.law_student_note.trim().length, s.id).toBeGreaterThan(0);
    }
  });
  it.runIf(REQUIRE_SIGNOFF)('RELEASE GATE: every scenario is signed off', () => {
    expect(all.filter((s) => s.agree !== true).map((s) => s.id)).toEqual([]);
  });
  if (agreed.length === 0) {
    it.skip('no signed-off scenarios yet', () => {});
  } else {
    it.each(agreed.map((s) => [s.id, s] as const))('%s', (_id, s) => {
      expect(fns[s.call](s.input, ...(s.extraArgs ?? []))).toEqual(s.expected);
    });
  }
});
