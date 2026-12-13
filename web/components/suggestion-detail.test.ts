// The detail under a suggested route, in both languages: reasons, quoted text with its source, missing facts, confidence,
// and the note that names show as placeholders. Text from the assistant is shown as text, never as markup.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { t, type Lang } from '../lib/i18n';
import type { SuggestionDetail } from '../lib/officer/suggestion-detail';
import { SuggestionDetailView } from './suggestion-detail';

const detail: SuggestionDetail = {
  reasons: ['[PERSON_1] says the advocate still holds the deposit.'],
  missingFacts: ['The date of the deposit.'],
  citations: [{ chunkId: 'advocates-act-s53#6', quote: 'it shall forthwith notify the person or firm' }],
  confidence: 'medium',
};

const render = (lang: Lang, value: SuggestionDetail) => renderToStaticMarkup(createElement(SuggestionDetailView, { lang, detail: value }));

describe.each(['en', 'sw'] as const)('the suggestion detail in %s', (lang) => {
  it('shows every part under its own heading, in the reader\'s language', () => {
    const html = render(lang, detail);
    for (const key of ['reasons', 'quotes', 'source', 'missing', 'confidence', 'placeholders'] as const) {
      expect(html).toContain(t(lang, `officer.suggestion.${key}`));
    }
    expect(html).toContain(t(lang, 'officer.suggestion.confidence.medium'));
    expect(html).toContain('[PERSON_1] says the advocate still holds the deposit.');
    expect(html).toContain('it shall forthwith notify the person or firm');
    expect(html).toContain('advocates-act-s53#6');
    expect(html).toContain('The date of the deposit.');
  });

  it('leaves out a heading that has nothing under it', () => {
    const html = render(lang, { ...detail, reasons: [], citations: [], missingFacts: [] });
    expect(html).not.toContain(t(lang, 'officer.suggestion.reasons'));
    expect(html).not.toContain(t(lang, 'officer.suggestion.quotes'));
    expect(html).not.toContain(t(lang, 'officer.suggestion.missing'));
    expect(html).toContain(t(lang, 'officer.suggestion.confidence'));
  });

  it('says the confidence in words, for each level', () => {
    for (const level of ['low', 'medium', 'high'] as const) {
      expect(render(lang, { ...detail, confidence: level })).toContain(t(lang, `officer.suggestion.confidence.${level}`));
    }
  });
});

describe('text from the assistant', () => {
  it('is escaped, not run as markup', () => {
    const html = render('en', { ...detail, reasons: ['<script>alert(1)</script>'], citations: [] });
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });
});

describe('the words', () => {
  it('call it a suggestion and never a verdict', () => {
    for (const lang of ['en', 'sw'] as const) {
      const words = ['reasons', 'quotes', 'source', 'missing', 'confidence', 'placeholders'].map((key) => t(lang, `officer.suggestion.${key}` as never)).join(' ');
      expect(words).not.toMatch(/fake|fraud|reject|verified authentic/i);
    }
    expect(t('en', 'officer.suggestion.reasons')).toBe('Reasons given for this suggestion');
  });
});
