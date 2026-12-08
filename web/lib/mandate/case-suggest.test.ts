// The officer's suggestion request: the complaint goes through the redactor with the form's parties, the answer is
// stored by the server, and nothing about the case's status is changed. The model is a fake provider.
import { describe, expect, it } from 'vitest';
import type { LlmProvider } from '../llm-providers';
import type { Rest } from '../advocate-link/rest';
import { chunkText } from './corpus';
import { FIXTURE_SOURCES } from './fixture-corpus';
import { complaintText, suggestForCase } from './case-suggest';

// Invented names and values only.
const CASE_ID = '22222222-2222-4222-8222-222222222222';
const CORPUS = FIXTURE_SOURCES.flatMap((s) => chunkText(s));
const GOOD_QUOTE = 'An advocate shall account to the client for every sum received on the client\'s behalf.';

function provider(answer: unknown): LlmProvider & { sent: string[] } {
  const sent: string[] = [];
  return {
    name: 'test', model: 'test-model', sent,
    async generate(request) {
      sent.push(request.user);
      return JSON.stringify(answer);
    },
  };
}

const goodAnswer = {
  route: '53_4_cd',
  citations: [{ chunkId: 'fixture-code#2', quote: GOOD_QUOTE }],
  reasons: ['Money is said to be held.'],
  missingFacts: ['The date of payment.'],
  confidence: 'medium',
};

function officerRest(tables: Record<string, Record<string, unknown>[]>): Rest & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    select: async (table: string, query: string) => { calls.push(`select ${table} ${query}`); return tables[table] ?? []; },
    insert: async (table: string) => { calls.push(`insert ${table}`); },
    rpc: async (name: string) => { calls.push(`rpc ${name}`); return null; },
  } as unknown as Rest & { calls: string[] };
}

const FORM = {
  s1_1a_first_name: 'Zqxwv',
  s1_1a_surname: 'Lumbari',
  s8_advocate_surname: 'Bimbaqo',
  s22_complaint: 'my advocate zqxwv lumbari has held my money from the sale and will not account for it',
  s15a_legal_work: 'conveyancing of a plot',
  s11d_last_contact_detail: 'unknown',
};

describe('the officer asks for a suggestion on a case', () => {
  it('redacts the complaint with the form\'s parties, stores the answer, and changes nothing else', async () => {
    const llm = provider(goodAnswer);
    const officer = officerRest({ cases: [{ respondent_type: 'advocate' }], help_forms: [{ form: FORM }] });
    const service = officerRest({});
    const result = await suggestForCase({ caseId: CASE_ID, officer, service, corpus: CORPUS, options: { llm: { provider: llm, cache: null } } });
    expect(result).toMatchObject({ status: 'suggested', route: '53_4_cd' });
    expect(llm.sent.join('\n').toLowerCase()).not.toContain('lumbari');
    expect(llm.sent.join('\n').toLowerCase()).not.toContain('zqxwv');
    expect(service.calls).toEqual(['insert ai_suggestions']);
    expect(officer.calls.some((c) => c.startsWith('rpc') || c.startsWith('insert'))).toBe(false);
  }, 30_000); // redaction runs on the full form; the default 5s limit is too tight when the suite runs in parallel

  it('reads only this case: the type and the form are selected by this case id, never another', async () => {
    const llm = provider(goodAnswer);
    const officer = officerRest({ cases: [{ respondent_type: 'advocate' }], help_forms: [{ form: FORM }] });
    const service = officerRest({});
    await suggestForCase({ caseId: CASE_ID, officer, service, corpus: CORPUS, options: { llm: { provider: llm, cache: null } } });
    expect(officer.calls).toContain(`select cases select=respondent_type&id=eq.${CASE_ID}&limit=1`);
    expect(officer.calls).toContain(`select help_forms select=form&case_id=eq.${CASE_ID}&limit=1`);
    expect(officer.calls).toHaveLength(2);
  });

  it('a judge or magistrate gets the rule route without asking the model, and it is stored as a rule suggestion', async () => {
    const llm = provider(goodAnswer);
    const officer = officerRest({ cases: [{ respondent_type: 'magistrate' }], help_forms: [{ form: FORM }] });
    const service = officerRest({});
    const result = await suggestForCase({ caseId: CASE_ID, officer, service, corpus: CORPUS, options: { llm: { provider: llm, cache: null } } });
    expect(result).toMatchObject({ status: 'rule', route: 'out_of_scope_other_body' });
    expect(llm.sent).toHaveLength(0);
  });

  it('refuses a case id that is not an id, with no call at all', async () => {
    const officer = officerRest({});
    expect(await suggestForCase({ caseId: "x'; drop", officer, service: officerRest({}), corpus: CORPUS })).toBeNull();
    expect(officer.calls).toHaveLength(0);
  });

  it('gives no suggestion for a case with no type (not the text "null"), and calls nothing', async () => {
    const llm = provider(goodAnswer);
    const service = officerRest({});
    const untyped = officerRest({ cases: [{ respondent_type: null }], help_forms: [{ form: FORM }] });
    expect(await suggestForCase({ caseId: CASE_ID, officer: untyped, service, corpus: CORPUS, options: { llm: { provider: llm, cache: null } } })).toBeNull();
    expect(llm.sent).toHaveLength(0);
    expect(service.calls).toHaveLength(0);
  });

  it('gives nothing when the case cannot be read, or the record has no complaint text', async () => {
    const service = officerRest({});
    expect(await suggestForCase({ caseId: CASE_ID, officer: officerRest({}), service, corpus: CORPUS })).toBeNull();
    const blank = officerRest({ cases: [{ respondent_type: 'advocate' }], help_forms: [{ form: { s22_complaint: 'unknown' } }] });
    expect(await suggestForCase({ caseId: CASE_ID, officer: blank, service, corpus: CORPUS })).toBeNull();
    expect(service.calls).toHaveLength(0);
  });
});

describe('the complaint text', () => {
  it('joins the complaint answers and skips the unknown ones', () => {
    expect(complaintText({ s22_complaint: 'a', s15a_legal_work: 'unknown', s11d_last_contact_detail: 'b' })).toBe('a\nb');
  });
});
