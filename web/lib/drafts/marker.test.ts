import { describe, expect, it } from 'vitest';
import { CASE_STATUSES } from '../rules/constants';
import { t } from '../i18n';
import { bodyForStatus } from './marker';
import { DRAFT_KINDS, ORDER_KINDS } from './templates';

const EN = `${t('en', 'draft.marker')}\n\nThe fee note text.`;
const SW = `${t('sw', 'draft.marker')}\n\nMaandishi ya ada.`;

/** The first line, which is the only line that changes with the state. */
const firstLine = (body: string) => body.split('\n')[0];

describe('the first line of an approved order, by the case status', () => {
  it('says approved and not yet issued while the case is at order_drafted', () => {
    expect(firstLine(bodyForStatus(EN, 'approved', 'en', 'fee_note_order', 'order_drafted'))).toBe(t('en', 'draft.marker.approved'));
  });

  it('says issued once the case is at order_issued', () => {
    expect(firstLine(bodyForStatus(EN, 'approved', 'en', 'fee_note_order', 'order_issued'))).toBe(t('en', 'draft.marker.issued'));
  });

  it('says only approved in any other case status', () => {
    expect(firstLine(bodyForStatus(EN, 'approved', 'en', 'fee_note_order', 'investigation'))).toBe(t('en', 'draft.marker.approved_only'));
  });

  it('shows the same three answers for every order kind', () => {
    for (const kind of ORDER_KINDS) {
      expect(firstLine(bodyForStatus(EN, 'approved', 'en', kind, 'order_drafted')), kind).toBe(t('en', 'draft.marker.approved'));
      expect(firstLine(bodyForStatus(EN, 'approved', 'en', kind, 'order_issued')), kind).toBe(t('en', 'draft.marker.issued'));
      expect(firstLine(bodyForStatus(EN, 'approved', 'en', kind, 'closed_recovered')), kind).toBe(t('en', 'draft.marker.approved_only'));
    }
  });
});

describe('"Issued" is shown only for an order at order_issued', () => {
  it('appears for no case status except order_issued, for every order kind', () => {
    for (const kind of ORDER_KINDS) {
      for (const status of CASE_STATUSES) {
        const shown = firstLine(bodyForStatus(EN, 'approved', 'en', kind, status));
        expect(shown === t('en', 'draft.marker.issued'), `${kind} at ${status}`).toBe(status === 'order_issued');
      }
    }
  });
});

describe('an approved draft that is not an order', () => {
  it('says only approved, in every case status, for every other draft kind', () => {
    const others = DRAFT_KINDS.filter((kind) => !(ORDER_KINDS as readonly string[]).includes(kind));
    expect(others.length).toBeGreaterThan(0);
    for (const kind of others) {
      for (const status of CASE_STATUSES) {
        expect(firstLine(bodyForStatus(EN, 'approved', 'en', kind, status)), `${kind} at ${status}`).toBe(t('en', 'draft.marker.approved_only'));
      }
    }
  });
});

describe('the other states and the rest of the text', () => {
  it('a draft that is not approved keeps its draft line', () => {
    expect(bodyForStatus(EN, 'draft', 'en', 'fee_note_order', 'order_drafted')).toBe(EN);
  });

  it('an issued draft says issued, and the text after the first line is kept', () => {
    expect(bodyForStatus(EN, 'issued', 'en', 'fee_note_order', 'order_issued')).toBe(`${t('en', 'draft.marker.issued')}\n\nThe fee note text.`);
  });

  it('a body with no draft line is left as it is', () => {
    expect(bodyForStatus('Other text', 'approved', 'en', 'fee_note_order', 'order_issued')).toBe('Other text');
  });
});

describe('a draft made in one language and read in the other', () => {
  it('an English draft read on the Kiswahili pages gets the Kiswahili state line', () => {
    expect(bodyForStatus(EN, 'approved', 'sw', 'call_for_answer', 'awaiting_advocate')).toBe(`${t('sw', 'draft.marker.approved_only')}\n\nThe fee note text.`);
  });

  it('a Kiswahili draft read in English gets the English state line', () => {
    expect(bodyForStatus(SW, 'approved', 'en', 'fee_note_order', 'order_issued')).toBe(`${t('en', 'draft.marker.issued')}\n\nMaandishi ya ada.`);
  });
});
