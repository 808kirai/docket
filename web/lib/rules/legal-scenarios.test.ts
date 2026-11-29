import { describe, it, expect } from 'vitest';
import scenarios from '../../../eval/data/legal-scenarios.json';
import * as rules from './index';

// Runs every golden scenario the law student has marked `agree: true`.
// Needs `resolveJsonModule` in tsconfig.json.
describe('law-student golden scenarios', () => {
  const agreed = scenarios.filter((s: any) => s.agree === true);
  it('at least one scenario has been signed off', () => expect(agreed.length).toBeGreaterThan(0));
  it.each(agreed.map((s: any) => [s.id, s]))('%s', (_id, s: any) => {
    expect((rules as any)[s.call](s.input, ...(s.extraArgs ?? []))).toEqual(s.expected);
  });
});
