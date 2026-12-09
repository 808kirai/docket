import { describe, expect, it } from 'vitest';
import { t } from '../i18n';
import { bodyForStatus, issuedStatuses, reachableFrom } from './marker';

const EN = `${t('en', 'draft.marker')}\n\nThe fee note text.`;
const SW = `${t('sw', 'draft.marker')}\n\nMaandishi ya ada.`;

describe('the first line of a draft, by its state', () => {
  it('a draft that is not approved keeps its draft line', () => {
    expect(bodyForStatus(EN, 'draft', 'en', 'fee_note_order', 'order_drafted')).toBe(EN);
  });

  it('an approved order whose case is still at order_drafted says it is approved and not yet issued', () => {
    expect(bodyForStatus(EN, 'approved', 'en', 'fee_note_order', 'order_drafted')).toBe(`${t('en', 'draft.marker.approved')}\n\nThe fee note text.`);
  });

  it('an approved order once the case has moved past the order says it is issued', () => {
    expect(bodyForStatus(EN, 'approved', 'en', 'fee_note_order', 'order_issued')).toBe(`${t('en', 'draft.marker.issued')}\n\nThe fee note text.`);
  });

  it('an approved draft that is not an order says only that it is approved, whatever the case status', () => {
    expect(bodyForStatus(EN, 'approved', 'en', 'call_for_answer', 'awaiting_advocate')).toBe(`${t('en', 'draft.marker.approved_only')}\n\nThe fee note text.`);
    expect(bodyForStatus(EN, 'approved', 'en', 'call_for_answer', 'order_issued')).toBe(`${t('en', 'draft.marker.approved_only')}\n\nThe fee note text.`);
  });

  it('an issued draft says it is issued', () => {
    expect(bodyForStatus(EN, 'issued', 'en', 'fee_note_order', 'order_issued')).toBe(`${t('en', 'draft.marker.issued')}\n\nThe fee note text.`);
  });

  it('the issued statuses are derived from the map: order_issued and closed_recovered, not order_drafted or a reopened case', () => {
    const issued = issuedStatuses();
    expect(issued.has('order_issued')).toBe(true);
    expect(issued.has('closed_recovered')).toBe(true);
    expect(issued.has('order_drafted')).toBe(false);
    expect(issued.has('reopened')).toBe(false);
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
