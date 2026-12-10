// Wiring pins: both case pages pass the settlement panel to CasePage, with the tracker and the confirm action. The
// pages are read as text, so dropping the slot from either page fails here.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('the settlement panel is passed to CasePage by both case pages', () => {
  it.each([
    ['en', '../app/(en)/staff/cases/[id]/page.tsx', 'OfficerSettlementTracker lang="en"'],
    ['sw', '../app/(sw)/sw/staff/cases/[id]/page.tsx', 'OfficerSettlementTracker lang="sw"'],
  ])('%s: the panel is built with its tracker and the confirm action, and passed in the settlement slot', (_lang, path, element) => {
    const page = read(path);
    expect(page).toContain(element);
    expect(page).toContain('trackerFor(settlementRows, view.status');
    expect(page).toContain('action={confirmPayment}');
    expect(page).toMatch(/review=\{review\} settlement=\{settlement\}/);
  });
});

describe('the missed check uses the demo-aware clock on both pages', () => {
  it.each([
    ['en', '../app/(en)/staff/cases/[id]/page.tsx'],
    ['sw', '../app/(sw)/sw/staff/cases/[id]/page.tsx'],
  ])('%s: the settlement uses loadEffectiveNow, and never the bare real clock', (_lang, path) => {
    const page = read(path);
    expect(page).toContain('settlementNow = await loadEffectiveNow(rest, realNow);');
    expect(page).toContain('tracker={trackerFor(settlementRows, view.status, settlementNow)}');
    expect(page).not.toMatch(/trackerFor\([^)]*new Date\(\)/);
    expect(page).not.toContain('loadDemoClock');
  });
});
