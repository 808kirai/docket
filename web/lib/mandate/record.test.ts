import { describe, expect, it } from 'vitest';
import { suggestionRow } from './record';
import type { MandateResult } from './suggest';

const llm = { provider: 'test', model: 'test-model', promptVersion: 'mandate-v1', promptHash: 'h1', cacheKey: 'k', redactedInput: '[PERSON_1] took money', redactedOutput: '{"route":"53_4_cd"}', attempts: 1, cached: false };

describe('the stored suggestion', () => {
  it('stores a model suggestion with the redacted input and no confidence number', () => {
    const result: MandateResult = { status: 'suggested', route: '53_4_cd', flags: [], reliesOn: 'model', suggestion: { route: '53_4_cd', citations: [], reasons: [], missingFacts: [], confidence: 'low' }, chunkIds: ['c#1'], llm };
    const row = suggestionRow('case-1', result)!;
    expect(row).toMatchObject({ case_id: 'case-1', kind: 'route', model: 'test-model', prompt_hash: 'h1', redacted_input: '[PERSON_1] took money', confidence: null, citations: [{ chunkId: 'c#1' }] });
  });

  it('stores a discarded answer too, so the audit shows it was made', () => {
    const row = suggestionRow('case-1', { status: 'discarded', reason: 'citation_not_in_corpus', flags: [], chunkIds: ['c#2'], llm })!;
    expect(row.output_json).toMatchObject({ status: 'discarded', reason: 'citation_not_in_corpus' });
  });

  it('stores nothing for a rule, a both-options case, or a case the model could not answer', () => {
    expect(suggestionRow('case-1', { status: 'rule', route: 'redirect_not_advocate', flags: [], reliesOn: 'rule', bothOptions: false })).toBeNull();
    expect(suggestionRow('case-1', { status: 'both_options', route: null, flags: [], reliesOn: 'officer' })).toBeNull();
    expect(suggestionRow('case-1', { status: 'needs_human', why: 'provider_error' })).toBeNull();
  });
});

describe('writing the stored suggestion', () => {
  it('inserts one row into ai_suggestions for a model answer, and none for a rule', async () => {
    const calls: { table: string; row: Record<string, unknown> }[] = [];
    const rest = { async insert(table: string, row: Record<string, unknown>) { calls.push({ table, row }); } };
    const { storeSuggestion } = await import('./record');
    const result: MandateResult = { status: 'discarded', reason: 'no_citation', flags: [], chunkIds: [], llm };
    expect(await storeSuggestion(rest, 'case-1', result)).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.table).toBe('ai_suggestions');
    expect(await storeSuggestion(rest, 'case-1', { status: 'rule', route: 'redirect_not_advocate', flags: [], reliesOn: 'rule', bothOptions: false })).toBe(false);
    expect(calls).toHaveLength(1);
  });
});
