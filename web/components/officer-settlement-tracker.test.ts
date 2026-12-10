// The settlement panel's HTML: a confirm button only for an unpaid instalment, the missed notice only when it is due,
// and a refusal shown as one short line.
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import en from '../lib/i18n/en.json';
import sw from '../lib/i18n/sw.json';
import type { SettleStatus, TrackerView } from '../lib/ihadr/tracker';
import { OfficerSettlementTracker } from './officer-settlement-tracker';

const CASE = '11111111-2222-3333-4444-555555555555';

const view: TrackerView = {
  lines: [
    { id: 'i1', amountText: 'KSh 150,000', dueText: '2026-12-03', paid: true, confirmedBy: 'Achieng Otieno' },
    { id: 'i2', amountText: 'KSh 25,500.50', dueText: '2026-12-10', paid: false, confirmedBy: null },
    { id: 'i3', amountText: 'KSh 10,000', dueText: '2026-12-17', paid: false, confirmedBy: null },
  ],
  missed: false,
};

function render(tracker: TrackerView | null, status: SettleStatus | null = null, lang: 'en' | 'sw' = 'en'): string {
  return renderToStaticMarkup(createElement(OfficerSettlementTracker, {
    lang, caseId: CASE, tracker, status, action: async () => {},
  }));
}

const escaped = (text: string) => text
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');

describe('the instalments', () => {
  it('each unpaid instalment has one confirm button, and a paid one has none', () => {
    const html = render(view);
    const forms = html.match(/<form[\s\S]*?<\/form>/g) ?? [];
    expect(forms).toHaveLength(2);
    expect(forms.join('')).toContain('name="instalmentId" value="i2"');
    expect(forms.join('')).toContain('name="instalmentId" value="i3"');
    expect(html).not.toContain('name="instalmentId" value="i1"');
  });

  it('a paid instalment shows who confirmed it, and an unpaid one shows its state', () => {
    const html = render(view);
    expect(html).toContain('Achieng Otieno');
    expect(html).toContain(escaped(en['officer.payment.status.unpaid']));
    expect(html).toContain(escaped(en['officer.payment.status.paid']));
  });

  it('the amounts and due dates are shown as given', () => {
    const html = render(view);
    expect(html).toContain('KSh 25,500.50');
    expect(html).toContain('2026-12-10');
  });

  it('a tracker with no instalments shows the empty line', () => {
    const html = render({ lines: [], missed: false });
    expect(html).toContain(escaped(en['officer.payment.empty']));
    expect(html).not.toContain('<table');
  });
});

describe('the missed notice', () => {
  it('is shown when an instalment is missed on a reopened case', () => {
    expect(render({ ...view, missed: true })).toContain(escaped(en['instalment.missed.notice']));
  });

  it('is not shown when nothing is missed', () => {
    expect(render(view)).not.toContain(escaped(en['instalment.missed.notice']));
  });
});

describe('a confirm refusal or result is one short line', () => {
  it('a refusal by the database shows its message', () => {
    const html = render(view, { kind: 'error', code: 'payment_not_confirmed_by_officer' });
    expect(html).toContain(escaped(en['officer.payment.error.payment_not_confirmed_by_officer']));
  });

  it('a result that is not a known code shows the fault line, never the code', () => {
    const html = render(view, { kind: 'error', code: 'anything_else' });
    expect(html).toContain(escaped(en['officer.payment.error.db_failed']));
    expect(html).not.toContain('anything_else');
  });

  it('a confirmed payment says so', () => {
    expect(render(view, { kind: 'confirmed' })).toContain(escaped(en['officer.payment.confirmed']));
  });

  it('the Kiswahili page shows the Kiswahili words', () => {
    expect(render(view, null, 'sw')).toContain(escaped(sw['officer.payment.title']));
  });
});

describe('no tracker, no section', () => {
  it('a case that is not in settlement or reopened renders nothing at all', () => {
    expect(render(null)).toBe('');
  });
});
