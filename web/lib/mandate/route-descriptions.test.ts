// Prompt v3: the short route descriptions come word for word from docs/legal-rules.md R02 and add nothing; the model is
// asked for a short reasoning note first; the answer may carry it or not. Out-of-scope and redirect routes stay rule-only.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { LlmProvider } from '../llm-providers';
import { ROUTES } from '../rules/constants';
import type { RespondentInput } from '../rules/types';
import { chunkText } from './corpus';
import { FIXTURE_SOURCES } from './fixture-corpus';
import { RouteSuggestionSchema } from './schema';
import { PROMPT_VERSION, ROUTE_DESCRIPTIONS, suggestMandate } from './suggest';

const RULES = readFileSync(join(__dirname, '..', '..', '..', 'docs', 'legal-rules.md'), 'utf8');
const R02 = RULES.slice(RULES.indexOf('### R02'), RULES.indexOf('### R03'));
const oneLine = (text: string) => text.replace(/\s+/g, ' ');

const CORPUS = FIXTURE_SOURCES.flatMap((s) => chunkText(s));
const ADVOCATE: RespondentInput = { type: 'advocate', onRoll: true, linkedToFirm: false, practisingCertificateCurrent: true };
const QUOTE = 'An advocate shall account to the client for every sum received on the client\'s behalf.';
const base = { scope: 'case:test', complaint: 'My advocate has held my money for months.', corpus: CORPUS, respondent: ADVOCATE, allegesForgeryOrFraud: false };

function provider(answer: unknown): LlmProvider & { systems: string[] } {
  const systems: string[] = [];
  return { name: 'test', model: 'test-model', systems, async generate(request) { systems.push(request.system); return JSON.stringify(answer); } };
}
const answer = (extra: Record<string, unknown> = {}) => ({
  ...extra, route: '53_4_cd', citations: [{ chunkId: 'fixture-code#2', quote: QUOTE }], reasons: ['Money is said to be held.'], missingFacts: [], confidence: 'medium',
});

describe('the route descriptions', () => {
  it('are each the R02 line for that route, word for word', () => {
    for (const [route, text] of ROUTE_DESCRIPTIONS) expect(oneLine(R02)).toContain(`- ${route}: ${text}`);
  });

  it('cover the five routes the model may suggest, and never the rule-only ones', () => {
    expect(ROUTE_DESCRIPTIONS.map(([route]) => route)).toEqual(['53_4_a', '53_4_b', '53_4_cd', '53_4_e', '53_5_ihadr']);
    for (const [route] of ROUTE_DESCRIPTIONS) expect(ROUTES).toContain(route);
  });

  it('are in the instructions, with the reasoning step, and no time limit or cap', async () => {
    const llm = provider(answer());
    await suggestMandate(base, { llm: { provider: llm, cache: null }, onDiscard: () => {} });
    const head = llm.systems[0]!.split('\n\nFixed rules:')[0]!;
    for (const [route, text] of ROUTE_DESCRIPTIONS) expect(head).toContain(`${route}: ${text}`);
    expect(head).toMatch(/In reasoning, first write a short note/);
    expect(head).not.toMatch(/\bdays?\b|KES|serious|aggravated/i);
  });

  it('are prompt version mandate-v3', () => {
    expect(PROMPT_VERSION).toBe('mandate-v3');
  });
});

describe('the reasoning field', () => {
  it('comes first in the schema the model is shown, and is optional', () => {
    expect(Object.keys(RouteSuggestionSchema.shape)[0]).toBe('reasoning');
    expect(RouteSuggestionSchema.safeParse(answer()).success).toBe(true);
    expect(RouteSuggestionSchema.safeParse(answer({ reasoning: 'Money held; no answer yet.' })).success).toBe(true);
    expect(RouteSuggestionSchema.safeParse(answer({ reasoning: 'x'.repeat(1501) })).success).toBe(false);
    expect(RouteSuggestionSchema.safeParse(answer({ reasoning: 42 })).success).toBe(false);
  });

  it('does not change the outcome: an answer with reasoning is suggested like one without', async () => {
    const out = await suggestMandate(base, { llm: { provider: provider(answer({ reasoning: 'Money held.' })), cache: null }, onDiscard: () => {} });
    expect(out).toMatchObject({ status: 'suggested', route: '53_4_cd' });
  });

  it('a model answer of a rule-only route is still discarded, with reasoning or without', async () => {
    const out = await suggestMandate(base, { llm: { provider: provider({ ...answer({ reasoning: 'A judge.' }), route: 'out_of_scope_other_body' }), cache: null }, onDiscard: () => {} });
    expect(out).toMatchObject({ status: 'discarded', reason: 'route_needs_rule' });
  });
});
