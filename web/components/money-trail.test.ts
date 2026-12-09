// The money trail's screen: every label shows its own figure, the figures are formatted as KSh with separators, the
// duplicate flag shows only when there is one, and the two empty states show their own lines.
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import en from '../lib/i18n/en.json';
import type { LedgerSummary } from '../lib/ledger/types';
import { formatKsh } from '../lib/money/display';
import { MoneyTrail } from './money-trail';

// Every figure differs, so a label that showed another label's figure would fail.
const summary: LedgerSummary = {
  trail: { inCents: 70_000_000, outCents: 25_000_000, netHeldCents: 45_000_000 },
  claim: { claimedCents: 120_000_000, admittedCents: 30_000_000, disputedCents: 40_000_000, unansweredCents: 50_000_000, totalCents: 120_000_000 },
  undisputedCents: 30_000_000,
  lines: [{
    id: 'l1',
    description: 'Fees',
    status: 'partly_admitted',
    sourceRef: 'doc:66666666-7777-8888-9999-000000000000#row:4',
    totals: { claimedCents: 10_000_000, admittedCents: 20_000_000, disputedCents: 30_000_000, unansweredCents: 40_000_000, totalCents: 98_760_000 },
  }],
  movements: [{
    id: 'm1',
    direction: 'third_party_to_advocate',
    amountCents: 12_340_000,
    occurredOn: '2026-12-02',
    sourceRef: 'manual:officer',
  }],
  possibleDuplicates: [],
};

const empty: LedgerSummary = {
  trail: { inCents: 0, outCents: 0, netHeldCents: 0 },
  claim: { claimedCents: 0, admittedCents: 0, disputedCents: 0, unansweredCents: 0, totalCents: 0 },
  undisputedCents: 0,
  lines: [],
  movements: [],
  possibleDuplicates: [],
};

function render(value: LedgerSummary | null): string {
  return renderToStaticMarkup(createElement(MoneyTrail, { lang: 'en', summary: value }));
}

/** React escapes the text it renders; the messages are compared in that same escaped form. */
const escaped = (text: string) => text
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');

/** The figure shown next to a label, read from its <dt>/<dd> pair. */
function figureBeside(html: string, label: string): string | undefined {
  const match = new RegExp(`${escaped(label).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}</dt><dd[^>]*>([^<]*)</dd>`).exec(html);
  return match?.[1];
}

describe('each label in the money trail shows its own figure', () => {
  const html = render(summary);

  it.each([
    [en['officer.money.claim.claimed'], summary.claim.claimedCents],
    [en['officer.money.claim.admitted'], summary.claim.admittedCents],
    [en['officer.money.claim.disputed'], summary.claim.disputedCents],
    [en['officer.money.claim.unanswered'], summary.claim.unansweredCents],
    [en['officer.money.trail.in'], summary.trail.inCents],
    [en['officer.money.trail.out'], summary.trail.outCents],
    [en['officer.money.trail.net'], summary.trail.netHeldCents],
  ])('%s shows %i cents as KSh with separators', (label, cents) => {
    expect(figureBeside(html, label)).toBe(formatKsh(cents));
  });

  it('a line and a movement show their own amounts, with separators', () => {
    expect(html).toContain(formatKsh(98_760_000));
    expect(html).toContain(formatKsh(12_340_000));
  });

  it('a negative net shows the minus sign in front of KSh', () => {
    const negative = render({ ...summary, trail: { ...summary.trail, netHeldCents: -50_000 } });
    expect(figureBeside(negative, en['officer.money.trail.net'])).toBe('−KSh 500');
  });
});

describe('the duplicate flag and the empty states', () => {
  it('the duplicate flag shows only when a statement row is counted in more than one movement', () => {
    const flagged = render({ ...summary, possibleDuplicates: [{ sourceRef: 'doc:x#row:1', movementIds: ['m1', 'm2'] }] });
    expect(flagged).toContain(escaped(en['officer.money.flag.duplicate']));
    expect(render(summary)).not.toContain(escaped(en['officer.money.flag.duplicate']));
  });

  it('a summary that could not be added up shows the "could not be added up" line', () => {
    expect(render(null)).toContain(escaped(en['officer.money.unreadable']));
  });

  it('a case with no lines and no movements shows the empty line', () => {
    const html = render(empty);
    expect(html).toContain(escaped(en['officer.money.empty']));
    expect(html).not.toContain(escaped(en['officer.money.unreadable']));
  });
});
