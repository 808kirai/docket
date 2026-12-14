// What the model is given besides the complaint: the chunk that says what the routes are, always, and instructions that say
// the assistant only suggests. Invented corpus text only; the model is a fake provider.
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { LlmProvider } from '../llm-providers';
import type { RespondentInput } from '../rules/types';
import { chunkText, type Chunk } from './corpus';
import { readCorpusFiles } from './corpus-files';
import { FIXTURE_SOURCES } from './fixture-corpus';
import { retrieve } from './retrieve';
import { PROMPT_VERSION, ROUTE_DEFINITION_CHUNK_IDS, suggestMandate } from './suggest';

const PINNED = 'advocates-act-s53#6';
// A made-up stand-in for the route-definition paragraph, with no word in common with the complaint below.
const DEFINITIONS: Chunk = {
  id: PINNED, source: 'advocates-act-s53',
  text: 'Paragraph (a) is the route for a complaint with no substance. Paragraph (c) is the route that calls for an answer.',
};
const PINNED_RECONCILIATION = 'advocates-act-s53#7';
// A made-up stand-in for the reconciliation paragraph, also with no word in common with the complaint.
const RECONCILIATION: Chunk = {
  id: PINNED_RECONCILIATION, source: 'advocates-act-s53',
  text: 'Paragraph (e) is the route for a plain talk between the two sides.',
};
const FIXTURE = FIXTURE_SOURCES.flatMap((s) => chunkText(s));
const CORPUS: Chunk[] = [...FIXTURE, DEFINITIONS];

const ADVOCATE: RespondentInput = { type: 'advocate', onRoll: true, linkedToFirm: false, practisingCertificateCurrent: true };
const COMPLAINT = 'My advocate has held my money for months and will not account for it.';
const QUOTE = 'An advocate shall account to the client for every sum received on the client\'s behalf.';
const base = { scope: 'case:test', complaint: COMPLAINT, corpus: CORPUS, respondent: ADVOCATE, allegesForgeryOrFraud: false };

function provider(answer: unknown): LlmProvider & { users: string[]; systems: string[] } {
  const users: string[] = [];
  const systems: string[] = [];
  return {
    name: 'test', model: 'test-model', users, systems,
    async generate(request) {
      users.push(request.user);
      systems.push(request.system);
      return JSON.stringify(answer);
    },
  };
}
const answer = (route = '53_4_cd', chunkId = 'fixture-code#2', quote = QUOTE) => ({
  route, citations: [{ chunkId, quote }], reasons: ['Money is said to be held.'], missingFacts: [], confidence: 'medium',
});
const ask = (llm: LlmProvider, overrides: Partial<typeof base> = {}) => suggestMandate({ ...base, ...overrides }, { llm: { provider: llm, cache: null }, onDiscard: () => {} });

describe('the route definitions are always given to the model', () => {
  it('names the s53(4) chunk and then the s53(5) chunk', () => {
    expect(ROUTE_DEFINITION_CHUNK_IDS).toEqual([PINNED, PINNED_RECONCILIATION]);
  });

  it('names chunks that exist in the real corpus: (4) lists the routes and (5) is the reconciliation text', () => {
    const real = readCorpusFiles(join(__dirname, '..', '..', '..', 'eval', 'corpus'), { production: true });
    const [routes, reconciliation] = ROUTE_DEFINITION_CHUNK_IDS.map((id) => real.find((c) => c.id === id));
    expect(routes?.text.startsWith('(4) ')).toBe(true);
    expect(routes?.text).toContain('(a) if it appears to the Commission');
    expect(reconciliation?.text.startsWith('(5) ')).toBe(true);
    expect(reconciliation?.text).toMatch(/reconciliation/i);
  });

  it('gives the s53(5) chunk too, before what retrieval returns, when the corpus has it', async () => {
    const llm = provider(answer());
    await ask(llm, { corpus: [...CORPUS, RECONCILIATION] });
    const user = llm.users[0]!;
    expect(retrieve(COMPLAINT, [...CORPUS, RECONCILIATION], 6).map((c) => c.id)).not.toContain(PINNED_RECONCILIATION);
    expect(user.indexOf(`[${PINNED}]`)).toBeGreaterThan(-1);
    expect(user.indexOf(`[${PINNED_RECONCILIATION}]`)).toBeGreaterThan(user.indexOf(`[${PINNED}]`));
    expect(user.indexOf(`[${PINNED_RECONCILIATION}]`)).toBeLessThan(user.indexOf(`[${retrieve(COMPLAINT, CORPUS, 6)[0]!.id}]`));
  });

  it('accepts a citation of the s53(5) chunk when the quote is word for word', async () => {
    const quote = 'Paragraph (e) is the route for a plain talk between the two sides.';
    const out = await ask(provider(answer('53_5_ihadr', PINNED_RECONCILIATION, quote)), { corpus: [...CORPUS, RECONCILIATION] });
    expect(out).toMatchObject({ status: 'suggested', route: '53_5_ihadr', chunkIds: [PINNED_RECONCILIATION] });
  });

  it('gives the chunk even when retrieval would not pick it, and before what retrieval returns', async () => {
    expect(retrieve(COMPLAINT, CORPUS, 6).map((c) => c.id)).not.toContain(PINNED);
    const llm = provider(answer());
    await ask(llm);
    const user = llm.users[0]!;
    const pinnedAt = user.indexOf(`[${PINNED}]`);
    const firstRetrievedAt = user.indexOf(`[${retrieve(COMPLAINT, CORPUS, 6)[0]!.id}]`);
    expect(pinnedAt).toBeGreaterThan(-1);
    expect(pinnedAt).toBeLessThan(firstRetrievedAt);
  });

  it('does not repeat it when retrieval already has it', async () => {
    const complaint = 'The complaint has no substance, I am told, but I want the route that calls for an answer.';
    expect(retrieve(complaint, CORPUS, 6).map((c) => c.id)).toContain(PINNED);
    const llm = provider(answer());
    await ask(llm, { complaint });
    expect(llm.users[0]!.split(`[${PINNED}]`)).toHaveLength(2);
  });

  it('changes nothing for a corpus that does not have it', async () => {
    const llm = provider(answer());
    await ask(llm, { corpus: FIXTURE });
    expect(llm.users[0]).not.toContain(PINNED);
    for (const chunk of retrieve(COMPLAINT, FIXTURE, 6)) expect(llm.users[0]).toContain(`[${chunk.id}]`);
  });

  it('accepts a citation of the pinned chunk when the quote is word for word', async () => {
    const quote = 'Paragraph (c) is the route that calls for an answer.';
    const out = await ask(provider(answer('53_4_cd', PINNED, quote)));
    expect(out).toMatchObject({ status: 'suggested', route: '53_4_cd', chunkIds: [PINNED] });
  });
});

describe('the instructions', () => {
  const instructionsOf = (system: string) => system.split('\n\nFixed rules:')[0]!;

  it('say the assistant only suggests and the officer decides, and no longer say "never reject"', async () => {
    const llm = provider(answer());
    await ask(llm);
    const head = instructionsOf(llm.systems[0]!);
    expect(head).toContain('You only suggest. The officer decides every route.');
    expect(head).not.toMatch(/never reject/i);
  });

  it('say which paragraphs of section 53(4) the route codes name (R02), and nothing more', async () => {
    const llm = provider(answer());
    await ask(llm);
    expect(instructionsOf(llm.systems[0]!)).toContain(
      'The route codes name the paragraphs of section 53(4) in the corpus: 53_4_a is paragraph (a), 53_4_b is (b), 53_4_cd is (c) and (d), and 53_4_e is (e).',
    );
  });

  it('say what 53_5_ihadr is in the words of R02 ("reconciliation"), with no section, time or cap', async () => {
    const llm = provider(answer());
    await ask(llm);
    const head = instructionsOf(llm.systems[0]!);
    expect(head).toContain('The route 53_5_ihadr is reconciliation.');
    expect(head).not.toMatch(/\bdays?\b|KES|serious|aggravated/i);
  });

  it('are a new prompt version', () => {
    expect(PROMPT_VERSION).toBe('mandate-v2');
  });

  it('still let the assistant suggest no substance (53_4_a): the officer decides', async () => {
    const out = await ask(provider(answer('53_4_a')));
    expect(out).toMatchObject({ status: 'suggested', route: '53_4_a' });
  });
});
