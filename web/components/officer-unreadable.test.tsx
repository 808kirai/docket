// A case-page section shows the "could not load" line only when its read failed. An empty section that loaded
// shows nothing, so an empty list is never mistaken for a failed read.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { t } from '@/lib/i18n';
import { UnreadableLine } from './officer-unreadable';

describe('the line for a section that could not load', () => {
  it('shows the line in both languages for a failed section', () => {
    for (const lang of ['en', 'sw'] as const) {
      const html = renderToStaticMarkup(<UnreadableLine lang={lang} unreadable={['deadlines']} section="deadlines" />);
      expect(html).toContain(t(lang, 'officer.case.section_unreadable'));
      expect(html).toContain('role="alert"');
    }
  });

  it('shows nothing for a section that loaded and is empty', () => {
    expect(renderToStaticMarkup(<UnreadableLine lang="en" unreadable={['drafts']} section="deadlines" />)).toBe('');
    expect(renderToStaticMarkup(<UnreadableLine lang="en" unreadable={[]} section="audit" />)).toBe('');
  });
});
