// What the panel shows of a stored suggestion: the newest one, with the assistant's reasons, quotes and missing facts
// read from the redacted answer. And whether a suggestion is offered at all from the case's status.
import { describe, expect, it } from 'vitest';
import type { Rest } from '../advocate-link/rest';
import type { LlmRecord } from '../llm';
import { suggestionRow } from '../mandate/record';
import { CASE_STATUSES, ROUTE_ALLOWED_FROM } from '../rules/constants';
import { suggestionDetail } from './suggestion-detail';
import { canChooseRoute, caseStatusOf, latestVisible } from './suggestions';

const CASE_ID = '22222222-2222-4222-8222-222222222222';

// Invented values only. The model's answer with placeholders, and the copy with the names put back.
const redactedAnswer = {
  route: '53_4_cd',
  citations: [{ chunkId: 'advocates-act-s53#6', quote: 'it shall forthwith notify the person or firm' }],
  reasons: ['[PERSON_1] says the advocate still holds the deposit.'],
  missingFacts: ['The date of the deposit.'],
  confidence: 'medium',
};
const restoredAnswer = { ...redactedAnswer, reasons: ['Brian Otieno says the advocate still holds the deposit.'] };

function storedOutput(): Record<string, unknown> {
  const llm: LlmRecord = {
    provider: 'test', model: 'test-model', promptVersion: 'mandate-v1', promptHash: 'h', cacheKey: 'k',
    redactedInput: '[complaint]\n[PERSON_1] ...', redactedOutput: JSON.stringify(redactedAnswer), attempts: 1, cached: false,
  };
  const row = suggestionRow(CASE_ID, {
    status: 'suggested', route: '53_4_cd', flags: [], reliesOn: 'model',
    suggestion: restoredAnswer as never, chunkIds: ['advocates-act-s53#6'], llm,
  });
  return row!.output_json;
}

describe('suggestionDetail', () => {
  it('reads the reasons, quotes, missing facts and confidence of a stored suggestion', () => {
    expect(suggestionDetail(storedOutput())).toEqual({
      reasons: ['[PERSON_1] says the advocate still holds the deposit.'],
      missingFacts: ['The date of the deposit.'],
      citations: [{ chunkId: 'advocates-act-s53#6', quote: 'it shall forthwith notify the person or firm' }],
      confidence: 'medium',
    });
  });

  it('never shows the restored copy: an older row that still holds one shows only the placeholder', () => {
    // Rows stored before the fix that keeps only the redacted answer hold the answer with the real name put back in
    // output.suggestion, and the hosted database keeps them until its next seed. This old shape is built by hand: it is
    // not what is stored now. The panel must not read it.
    const oldRow = { ...storedOutput(), suggestion: restoredAnswer };
    expect(JSON.stringify(oldRow.suggestion)).toContain('Brian Otieno');
    expect(JSON.stringify(suggestionDetail(oldRow))).not.toContain('Brian');
    expect(JSON.stringify(suggestionDetail(oldRow))).toContain('[PERSON_1]');
  });

  it('what is stored now holds no restored copy at all', () => {
    expect(JSON.stringify(storedOutput())).not.toContain('Brian');
  });

  it.each([
    ['a seeded row, whose answer is "[redacted]"', { status: 'suggested', route: '53_4_cd', redactedOutput: '[redacted]' }],
    ['no stored answer', { status: 'suggested', route: '53_4_cd' }],
    ['an answer that is not JSON', { redactedOutput: 'not json' }],
    ['an answer with a route that does not exist', { redactedOutput: JSON.stringify({ ...redactedAnswer, route: 'made_up' }) }],
    ['an answer with an extra field', { redactedOutput: JSON.stringify({ ...redactedAnswer, verdict: 'reject' }) }],
    ['null', null],
    ['a string', 'text'],
  ])('is null for %s', (_name, output) => {
    expect(suggestionDetail(output)).toBeNull();
  });
});

describe('latestVisible', () => {
  const at = (id: string, createdAt: string, status = 'suggested') => ({ id, createdAt, output: { status } });
  const a = at('a', '2026-12-12T09:00:00+00:00');
  const b = at('b', '2026-12-12T10:00:00+00:00');
  const c = at('c', '2026-12-12T11:00:00+00:00');

  it('is the newest, whatever order the list comes in', () => {
    expect(latestVisible([c, b, a])?.id).toBe('c');
    expect(latestVisible([a, b, c])?.id).toBe('c');
    expect(latestVisible([b, c, a])?.id).toBe('c');
  });

  it('skips a discarded answer, which is never offered for review', () => {
    expect(latestVisible([at('d', '2026-12-12T12:00:00+00:00', 'discarded'), c, b])?.id).toBe('c');
  });

  it('is null with nothing to review', () => {
    expect(latestVisible([])).toBeNull();
    expect(latestVisible([at('d', '2026-12-12T12:00:00+00:00', 'discarded')])).toBeNull();
  });

  it('of two at the same time keeps the first, the newest in the list order', () => {
    expect(latestVisible([at('x', '2026-12-12T10:00:00+00:00'), at('y', '2026-12-12T10:00:00+00:00')])?.id).toBe('x');
  });

  it('two identical requests show one suggestion', () => {
    expect(latestVisible([at('second', '2026-12-12T10:05:00+00:00'), at('first', '2026-12-12T10:00:00+00:00')])?.id).toBe('second');
  });
});

describe('canChooseRoute', () => {
  it.each(CASE_STATUSES)('%s: offered exactly when some route may be chosen from it', (status) => {
    expect(canChooseRoute(status)).toBe(Object.values(ROUTE_ALLOWED_FROM).some((from) => (from as readonly string[]).includes(status)));
  });

  it('is not offered once the advocate has been asked to answer, and is offered at the preliminary enquiry', () => {
    expect(canChooseRoute('awaiting_advocate')).toBe(false);
    expect(canChooseRoute('preliminary_enquiry')).toBe(true);
  });

  it('is not offered for a status it does not know', () => {
    expect(canChooseRoute('made_up')).toBe(false);
  });
});

describe('caseStatusOf', () => {
  const restOf = (rows: unknown[] | Error) => {
    const queries: string[] = [];
    const rest = { select: async (_table: string, query: string) => { queries.push(query); if (rows instanceof Error) throw rows; return rows; } } as unknown as Rest;
    return { rest, queries };
  };

  it('reads the status of this case only', async () => {
    const { rest, queries } = restOf([{ status: 'awaiting_advocate' }]);
    expect(await caseStatusOf(rest, CASE_ID)).toBe('awaiting_advocate');
    expect(queries).toEqual([`select=status&id=eq.${CASE_ID}&limit=1`]);
  });

  it('is null for an id that is not an id, with no read', async () => {
    const { rest, queries } = restOf([{ status: 'received' }]);
    expect(await caseStatusOf(rest, "x'; drop")).toBeNull();
    expect(queries).toEqual([]);
  });

  it.each([[[]], [[{ status: 3 }]], [new Error('down')]])('is null when it cannot be read: %o', async (rows) => {
    expect(await caseStatusOf(restOf(rows as unknown[] | Error).rest, CASE_ID)).toBeNull();
  });
});
