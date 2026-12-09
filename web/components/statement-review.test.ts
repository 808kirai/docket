// The core rule of the review, checked on the HTML the page sends: nothing is ticked and no direction is chosen for
// the officer. If a row is ticked by default, or a direction is pre-selected, these tests fail.
// The flag line shows the parser's stored check, as it was stored, and nothing else.
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import en from '../lib/i18n/en.json';
import { StatementReviewTable } from './statement-review';

const CASE = '11111111-2222-3333-4444-555555555555';
const DOC = '66666666-7777-8888-9999-000000000000';

type Check = 'ok' | 'inconsistent' | 'unchecked' | null;

const rows = [
  { id: 'a', row_no: 1, occurred_on: '2026-12-01', details: 'Deposit', paid_in_cents: 450000, withdrawn_cents: 0 },
  { id: 'b', row_no: 2, occurred_on: '2026-12-02', details: null, paid_in_cents: 0, withdrawn_cents: 20000 },
];

function render(check: Check = 'ok'): string {
  return renderToStaticMarkup(createElement(StatementReviewTable, {
    lang: 'en', caseId: CASE, review: { documentId: DOC, check, rows }, status: null, action: async () => {},
  }));
}

/** React escapes the text it renders; the flag messages are compared in that same escaped form. */
const escaped = (text: string) => text
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');

describe('the review table shows every row unticked, with no direction chosen', () => {
  it('no checkbox is checked when the table is shown', () => {
    const boxes = render().match(/<input[^>]*type="checkbox"[^>]*>/g) ?? [];
    expect(boxes).toHaveLength(2);
    for (const box of boxes) expect(box).not.toMatch(/\bchecked\b/);
  });

  it('in each direction list only the empty "Choose a direction" option is selected', () => {
    const selects = render().match(/<select[\s\S]*?<\/select>/g) ?? [];
    expect(selects).toHaveLength(2);
    for (const select of selects) {
      const options = select.match(/<option[^>]*>/g) ?? [];
      const selected = options.filter((option) => /\bselected\b/.test(option));
      expect(selected).toHaveLength(1);
      expect(selected[0]).toContain('value=""');
    }
  });
});

describe('the flag line shows the parser\'s stored check', () => {
  it('a statement stored as inconsistent shows the inconsistent message', () => {
    expect(render('inconsistent')).toContain(escaped(en['officer.upload.flag.inconsistent']));
  });

  it('a statement stored as ok or unchecked shows its own message, and not the inconsistent one', () => {
    expect(render('ok')).toContain(escaped(en['officer.upload.flag.ok']));
    expect(render('ok')).not.toContain(escaped(en['officer.upload.flag.inconsistent']));
    expect(render('unchecked')).toContain(escaped(en['officer.upload.flag.unchecked']));
    expect(render('unchecked')).not.toContain(escaped(en['officer.upload.flag.inconsistent']));
  });

  it('no stored check shows no flag line at all', () => {
    const html = render(null);
    for (const key of ['officer.upload.flag.ok', 'officer.upload.flag.inconsistent', 'officer.upload.flag.unchecked'] as const) {
      expect(html).not.toContain(escaped(en[key]));
    }
  });
});
