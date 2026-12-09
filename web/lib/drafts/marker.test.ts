import { describe, expect, it } from 'vitest';
import { t } from '../i18n';
import { bodyForStatus } from './marker';

const BODY_EN = `${t('en', 'draft.marker')}\n\nThe fee note text.`;
const BODY_SW = `${t('sw', 'draft.marker')}\n\nMaandishi ya ada.`;

describe('the first line of a draft body, by status', () => {
  it('a draft keeps its draft line', () => {
    expect(bodyForStatus(BODY_EN, 'draft', 'en')).toBe(BODY_EN);
  });

  it('an approved draft says it is approved and not yet issued, and keeps the rest of the text', () => {
    expect(bodyForStatus(BODY_EN, 'approved', 'en')).toBe(`${t('en', 'draft.marker.approved')}\n\nThe fee note text.`);
    expect(bodyForStatus(BODY_EN, 'approved', 'en')).not.toContain('DRAFT');
  });

  it('an issued draft says it is issued', () => {
    expect(bodyForStatus(BODY_EN, 'issued', 'en')).toBe(`${t('en', 'draft.marker.issued')}\n\nThe fee note text.`);
  });

  it('a Kiswahili draft is read the same way, with the Kiswahili line', () => {
    expect(bodyForStatus(BODY_SW, 'approved', 'sw')).toBe(`${t('sw', 'draft.marker.approved')}\n\nMaandishi ya ada.`);
  });

  it('a body with no draft line is left as it is', () => {
    expect(bodyForStatus('Other text', 'approved', 'en')).toBe('Other text');
  });
});
