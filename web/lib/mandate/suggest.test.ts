import { describe, expect, it, vi } from 'vitest';
import type { LlmProvider } from '../llm-providers';
import { chunkText } from './corpus';
import { FIXTURE_SOURCES } from './fixture-corpus';
import { suggestMandate } from './suggest';
import type { RespondentInput } from '../rules/types';

const CORPUS = FIXTURE_SOURCES.flatMap((s) => chunkText(s));
const ADVOCATE: RespondentInput = { type: 'advocate', onRoll: true, linkedToFirm: false, practisingCertificateCurrent: true };
const COMPLAINT = 'My advocate Peter Ochieng has held my money for months and will not account for it.';
const GOOD_QUOTE = 'An advocate shall account to the client for every sum received on the client\'s behalf.';

/** A provider that answers with the given JSON text, and records what it was sent. */
function provider(answer: unknown): LlmProvider & { sent: string[] } {
  const sent: string[] = [];
  return {
    name: 'test', model: 'test-model', sent,
    async generate(request) {
      sent.push(request.user);
      return typeof answer === 'string' ? answer : JSON.stringify(answer);
    },
  };
}

const goodAnswer = (quote = GOOD_QUOTE, chunkId = 'fixture-code#2') => ({
  route: '53_4_cd', citations: [{ chunkId, quote }], reasons: ['Money is said to be held.'], missingFacts: ['The date of payment.'], confidence: 'medium',
});

const base = { scope: 'case:test', complaint: COMPLAINT, corpus: CORPUS, respondent: ADVOCATE, allegesForgeryOrFraud: false };

describe('the mandate assistant', () => {
  it('suggests a route with a verbatim citation, and the complaint leaves the process redacted', async () => {
    const llm = provider(goodAnswer());
    const out = await suggestMandate(base, { llm: { provider: llm, cache: null } });
    expect(out).toMatchObject({ status: 'suggested', route: '53_4_cd', reliesOn: 'model', chunkIds: ['fixture-code#2'] });
    expect(llm.sent.join('\n')).not.toContain('Peter Ochieng');
  });

  it('discards a fake citation: the quote is not in the corpus, and the discard is logged without the quote', async () => {
    const llm = provider(goodAnswer('The Commission shall hang the advocate in the square at noon.'));
    const logged: [string, string[]][] = [];
    const out = await suggestMandate(base, { llm: { provider: llm, cache: null }, onDiscard: (r, ids) => logged.push([r, ids]) });
    expect(out).toMatchObject({ status: 'discarded', reason: 'citation_not_in_corpus', flags: [], chunkIds: ['fixture-code#2'] });
    expect(logged).toEqual([['citation_not_in_corpus', ['fixture-code#2']]]);
    expect(JSON.stringify(logged)).not.toContain('hang');
  });

  it('discards a citation that names a chunk which is not in the corpus', async () => {
    const llm = provider(goodAnswer(GOOD_QUOTE, 'made-up#9'));
    expect(await suggestMandate(base, { llm: { provider: llm, cache: null }, onDiscard: () => {} })).toMatchObject({ status: 'discarded', reason: 'citation_not_in_corpus' });
  });

  it('discards the whole suggestion when one of two citations is not verbatim, even if the other is', async () => {
    const twoCitations = { ...goodAnswer(), citations: [
      { chunkId: 'fixture-code#2', quote: GOOD_QUOTE },
      { chunkId: 'fixture-code#2', quote: GOOD_QUOTE.replace('account', 'acount') },
    ] };
    const out = await suggestMandate(base, { llm: { provider: provider(twoCitations), cache: null }, onDiscard: () => {} });
    expect(out).toMatchObject({ status: 'discarded', reason: 'citation_not_in_corpus' });
  });

  it('discards a suggestion with no citation at all', async () => {
    const llm = provider({ ...goodAnswer(), citations: [] });
    expect(await suggestMandate(base, { llm: { provider: llm, cache: null }, onDiscard: () => {} })).toMatchObject({ status: 'discarded', reason: 'no_citation' });
  });

  it('a one-word quote never passes, even when the word is in the corpus', async () => {
    const llm = provider(goodAnswer('account'));
    expect(await suggestMandate(base, { llm: { provider: llm, cache: null }, onDiscard: () => {} })).toMatchObject({ status: 'discarded', reason: 'citation_not_in_corpus' });
  });

  it('the model cannot choose an out-of-scope or redirect route: that needs a rule', async () => {
    const llm = provider({ ...goodAnswer(), route: 'redirect_not_advocate' });
    expect(await suggestMandate(base, { llm: { provider: llm, cache: null }, onDiscard: () => {} })).toMatchObject({ status: 'discarded', reason: 'route_needs_rule' });
  });

  it('a magistrate is routed by the rule, and the model is not asked at all', async () => {
    const llm = provider(goodAnswer());
    const out = await suggestMandate({ ...base, respondent: { ...ADVOCATE, type: 'magistrate' } }, { llm: { provider: llm, cache: null } });
    expect(out).toEqual({ status: 'rule', route: 'out_of_scope_other_body', flags: ['R14_OUT_OF_SCOPE_RESPONDENT'], reliesOn: 'rule', bothOptions: false });
    expect(llm.sent).toEqual([]);
  });

  it('a forgery or fraud allegation shows the officer both options and asks the model nothing (R20)', async () => {
    const llm = provider(goodAnswer());
    const out = await suggestMandate({ ...base, allegesForgeryOrFraud: true }, { llm: { provider: llm, cache: null } });
    expect(out).toEqual({ status: 'both_options', route: null, flags: ['R20_FORGERY_OR_FRAUD'], reliesOn: 'officer' });
    expect(llm.sent).toEqual([]);
  });

  it('an answer that is not the schema is refused, and the caller hears it needs a person', async () => {
    const llm = provider('{"route":"whatever"}');
    expect(await suggestMandate(base, { llm: { provider: llm, cache: null } })).toEqual({ status: 'needs_human', why: 'invalid_output' });
  });

  it('with no model configured, the caller hears it needs a person and nothing is guessed', async () => {
    const out = await suggestMandate(base, { llm: { env: {}, cache: null } });
    expect(out).toEqual({ status: 'needs_human', why: 'not_configured' });
  });

  it('the default log names the reason and the ids, not the quote', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const llm = provider(goodAnswer('an invented sentence of the Commission that is not in it'));
    await suggestMandate(base, { llm: { provider: llm, cache: null } });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('citation_not_in_corpus'));
    expect(warn.mock.calls.flat().join(' ')).not.toContain('invented sentence');
    warn.mockRestore();
  });
});
