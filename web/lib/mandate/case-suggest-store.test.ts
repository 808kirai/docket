// A failure while storing the suggestion is placed at "store", so the log does not blame the model for it.
import { describe, expect, it, vi } from 'vitest';
import type { Rest } from '../advocate-link/rest';
import type { LlmProvider } from '../llm-providers';
import { suggestForCase } from './case-suggest';

// Invented values only. The answer quotes nothing, so it is discarded, and a discarded answer is stored too.
const answer = { route: '53_4_cd', citations: [], reasons: [], missingFacts: [], confidence: 'low' };
const llm: LlmProvider = { name: 'test', model: 'test-model', generate: async () => JSON.stringify(answer) };

describe('suggestForCase', () => {
  it('names the store step when the write fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const rows: Record<string, unknown[]> = { cases: [{ respondent_type: 'advocate' }], help_forms: [{ form: { s22_complaint: 'the deposit is still held' } }] };
    const officer = { select: async (table: string) => rows[table] ?? [] } as unknown as Rest;
    const service = { insert: async () => { throw new Error('insert refused'); } } as unknown as Rest;
    const stages: string[] = [];
    await expect(suggestForCase({
      caseId: '22222222-2222-4222-8222-222222222222', officer, service, corpus: [],
      options: { llm: { provider: llm, cache: null } }, onStage: (stage) => stages.push(stage),
    })).rejects.toThrow('insert refused');
    expect(stages).toEqual(['read', 'model', 'store']);
    vi.restoreAllMocks();
  });
});
