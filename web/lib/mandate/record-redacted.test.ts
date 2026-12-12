// What is stored for a suggestion holds the redacted answer only: the placeholders stay in place, and the copy with the
// real names put back for the request never reaches the database.
import { describe, expect, it } from 'vitest';
import type { Rest } from '../advocate-link/rest';
import type { LlmProvider } from '../llm-providers';
import { suggestForCase } from './case-suggest';
import { chunkText } from './corpus';
import { FIXTURE_SOURCES } from './fixture-corpus';
import { suggestionRow } from './record';
import type { MandateResult } from './suggest';

// Invented names only.
const llm = {
  provider: 'test', model: 'test-model', promptVersion: 'mandate-v1', promptHash: 'h1', cacheKey: 'k',
  redactedInput: '[PERSON_1] paid a deposit',
  redactedOutput: JSON.stringify({ route: '53_4_cd', citations: [], reasons: ['[PERSON_1] says the money is held.'], missingFacts: [], confidence: 'low' }),
  attempts: 1, cached: false,
};
const restored = { route: '53_4_cd', citations: [], reasons: ['Zqxwv Lumbari says the money is held.'], missingFacts: [], confidence: 'low' };

describe('the stored row', () => {
  it('keeps the placeholder, not the name the request put back', () => {
    const result: MandateResult = { status: 'suggested', route: '53_4_cd', flags: [], reliesOn: 'model', suggestion: restored as never, chunkIds: [], llm };
    const row = suggestionRow('case-1', result)!;
    const stored = JSON.stringify(row);
    expect(stored).toContain('[PERSON_1] says the money is held.');
    expect(stored).not.toContain('Zqxwv');
    expect(stored).not.toContain('Lumbari');
    expect(row.output_json).toMatchObject({ status: 'suggested', route: '53_4_cd', suggestion: { reasons: ['[PERSON_1] says the money is held.'] } });
  });

  it.each([[null], ['not json'], ['']])('has no suggestion field when the stored answer is %j, and still stores the route', (redactedOutput) => {
    const result: MandateResult = { status: 'suggested', route: '53_4_cd', flags: [], reliesOn: 'model', suggestion: restored as never, chunkIds: [], llm: { ...llm, redactedOutput } };
    const row = suggestionRow('case-1', result)!;
    expect(row.output_json).not.toHaveProperty('suggestion');
    expect(row.output_json).toMatchObject({ status: 'suggested', route: '53_4_cd', redactedOutput });
    expect(JSON.stringify(row)).not.toContain('Zqxwv');
  });
});

describe('a suggestion made from a form with real names', () => {
  const CORPUS = FIXTURE_SOURCES.flatMap((s) => chunkText(s));
  const QUOTE = 'An advocate shall account to the client for every sum received on the client\'s behalf.';
  const FORM = {
    s1_1a_first_name: 'Zqxwv', s1_1a_surname: 'Lumbari', s8_advocate_surname: 'Bimbaqo',
    s22_complaint: 'my advocate bimbaqo has held my money and will not account for it',
  };

  it('stores a row with no real name in it, anywhere', async () => {
    // The fake model refers to the person by the placeholder it was shown.
    const provider: LlmProvider = {
      name: 'test', model: 'test-model',
      async generate(request) {
        const token = /\[[A-Z]+(?:_[A-Z]+)*_\d+\]/.exec(request.user)?.[0] ?? '[PERSON_1]';
        return JSON.stringify({
          route: '53_4_cd', citations: [{ chunkId: 'fixture-code#2', quote: QUOTE }],
          reasons: [`${token} says the advocate holds the money.`], missingFacts: [], confidence: 'medium',
        });
      },
    };
    const inserted: { table: string; row: Record<string, unknown> }[] = [];
    const officer = { select: async (table: string) => (table === 'cases' ? [{ respondent_type: 'advocate' }] : [{ form: FORM }]) } as unknown as Rest;
    const service = { insert: async (table: string, row: Record<string, unknown>) => { inserted.push({ table, row }); } } as unknown as Rest;
    const result = await suggestForCase({
      caseId: '22222222-2222-4222-8222-222222222222', officer, service, corpus: CORPUS, options: { llm: { provider, cache: null } },
    });
    expect(result).toMatchObject({ status: 'suggested' });
    // The request's own copy has the name put back, which is why this matters.
    expect(JSON.stringify((result as { suggestion: unknown }).suggestion).toLowerCase()).toMatch(/zqxwv|lumbari|bimbaqo/);
    expect(inserted).toHaveLength(1);
    const stored = JSON.stringify(inserted[0]!.row).toLowerCase();
    for (const name of ['zqxwv', 'lumbari', 'bimbaqo']) expect(stored).not.toContain(name);
    expect(stored).toMatch(/\[[a-z]+(?:_[a-z]+)*_\d+\] says the advocate holds the money/);
  }, 30_000);
});
