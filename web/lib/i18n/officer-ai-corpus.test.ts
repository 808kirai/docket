// The officer never sees a variable name. When the corpus is unavailable the panel says the same neutral thing as any
// failed suggestion; the cause goes to the server log by name, not to the page.
import { describe, expect, it } from 'vitest';
import { t } from './index';

describe('the corpus-unavailable line on the suggestion panel', () => {
  it('is the neutral failed-suggestion line, in both languages, with no variable name', () => {
    for (const lang of ['en', 'sw'] as const) {
      expect(t(lang, 'officer.ai.corpus')).toBe(t(lang, 'officer.ai.failed'));
      expect(t(lang, 'officer.ai.corpus')).not.toMatch(/MANDATE|_DIR|corpus_dir/i);
    }
  });
});
