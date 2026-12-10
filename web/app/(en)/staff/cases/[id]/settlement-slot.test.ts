// Pins the settlement slot on both case pages: each passes the setup form while the case is in ihadr, and the tracker
// otherwise. A route that loses either panel fails here, since a build does not show it.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
const routes = {
  en: read('./page.tsx'),
  sw: read('../../../../(sw)/sw/staff/cases/[id]/page.tsx'),
};

describe.each(['en', 'sw'] as const)('the %s case page settlement slot', (lang) => {
  const text = routes[lang];

  it('shows the setup form while the case is in ihadr', () => {
    expect(text).toMatch(/view\.status === "ihadr"\s*\n?\s*\?\s*<OfficerSettlementSetup lang="[a-z]+"/);
    expect(text).toContain(`<OfficerSettlementSetup lang="${lang}"`);
    expect(text).toContain('action={saveSettlement}');
  });

  it('shows the tracker otherwise', () => {
    expect(text).toContain(`<OfficerSettlementTracker lang="${lang}"`);
  });

  it('passes the slot into CasePage', () => {
    expect(text).toMatch(/settlement=\{settlement\}|settlement=\{/);
  });
});
