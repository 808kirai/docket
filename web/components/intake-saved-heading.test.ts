import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { t } from '../lib/i18n';
import { SavedHeading } from './intake-saved-heading';

describe('the saved-complaint title', () => {
  it('is a heading, in English and Kiswahili', () => {
    for (const lang of ['en', 'sw'] as const) {
      const html = renderToStaticMarkup(createElement(SavedHeading, { lang }));
      expect(html).toMatch(/^<h3[^>]*>/);
      expect(html).toContain(t(lang, 'intake.savedHeading'));
    }
  });
});
