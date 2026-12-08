// The case page renders a minimal case (empty sections), and a section that cannot be read is shown empty, not as a
// missing case. Only the case row itself decides whether the page is a 404.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LinkError } from '../advocate-link/errors';
import type { Rest } from '../advocate-link/rest';
import { loadCase } from './data';

const CASE = '66666666-6666-4666-8666-666666666666';

/** A minimal dashboard case: no respondent type, no suit flag, no drafts, no suggestions, no audit rows. */
const MINIMAL_CASE = {
  id: CASE, file_ref: 'ACC/2026/000009', status: 'order_drafted', civil_suit_filed: null,
  respondent_type: null, screening_flags: [],
};

function rest(options: { caseRows?: Record<string, unknown>[]; failing?: string[] } = {}): Rest {
  const failing = new Set(options.failing ?? []);
  return {
    async select(table) {
      if (table === 'cases') return options.caseRows ?? [MINIMAL_CASE];
      if (failing.has(table)) throw new LinkError('db_failed');
      return [];
    },
    async insert() { throw new Error('the page never writes'); },
    async rpc() { throw new Error('the page never writes'); },
  };
}

afterEach(() => vi.restoreAllMocks());

describe('the case page for a minimal case', () => {
  it('renders every section empty, with no screening shown as "null"', async () => {
    const view = await loadCase(rest(), CASE);
    expect(view).toMatchObject({ reference: 'ACC/2026/000009', status: 'order_drafted', civilSuitFiled: null, suggestions: [], deadlines: [], drafts: [], audit: [] });
    expect(view!.screening).toBeUndefined();
  });

  it('is not a missing case when only the sections fail to read', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const view = await loadCase(rest({ failing: ['ai_suggestions', 'deadlines', 'drafts', 'audit_log'] }), CASE);
    expect(view).not.toBeNull();
    expect(view).toMatchObject({ suggestions: [], deadlines: [], drafts: [], audit: [] });
    expect(log).toHaveBeenCalledTimes(4);
  });

  it('logs the table and the error code only, never the case id', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await loadCase(rest({ failing: ['audit_log'] }), CASE);
    const text = log.mock.calls.map((args) => args.join(' ')).join('\n');
    expect(text).toContain('audit_log');
    expect(text).toContain('db_failed');
    expect(text).not.toContain(CASE);
  });

  it('marks a section that failed to load, so the page can say so', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const view = await loadCase(rest({ failing: ['deadlines'] }), CASE);
    expect(view!.unreadable).toEqual(['deadlines']);
  });

  it('marks nothing for a section that loaded and is empty', async () => {
    const view = await loadCase(rest(), CASE);
    expect(view!.unreadable).toEqual([]);
    expect(view!.deadlines).toEqual([]);
  });

  it('is missing only when the case row is not there', async () => {
    expect(await loadCase(rest({ caseRows: [] }), CASE)).toBeNull();
  });

  it('a failure to read the case row itself is an error, not a missing case', async () => {
    const broken: Rest = {
      async select() { throw new LinkError('db_failed'); },
      async insert() { throw new Error('no'); },
      async rpc() { throw new Error('no'); },
    };
    await expect(loadCase(broken, CASE)).rejects.toMatchObject({ code: 'db_failed' });
  });

  it('a bad id is refused before any read', async () => {
    await expect(loadCase(rest(), 'not-an-id')).rejects.toThrow(RangeError);
  });
});
