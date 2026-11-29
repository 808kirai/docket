import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { RULES_VERSION } from './constants';

// R22: the code and docs/legal-rules.md always carry the same rules version.
const rulesFile = fileURLToPath(new URL('../../../docs/legal-rules.md', import.meta.url));
const statusLine = readFileSync(rulesFile, 'utf8').split(/\r?\n/).find((line) => line.startsWith('Status:')) ?? '';

describe('rules version', () => {
  it('legal-rules.md has a status line with a version', () => {
    expect(statusLine).toMatch(/^Status: .+ Version: \S+$/);
  });
  it('RULES_VERSION matches the version in legal-rules.md', () => {
    expect(statusLine.match(/Version: (\S+)$/)?.[1]).toBe(RULES_VERSION);
  });
  it('a draft version is only used while the rules are marked DRAFT', () => {
    expect(RULES_VERSION.includes('draft')).toBe(statusLine.includes('DRAFT'));
  });
});
