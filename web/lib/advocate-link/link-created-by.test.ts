// issueLink records the officer who asked for the link (created_by, 0024) when it is given one, and leaves the column
// out otherwise, as before. The token is never part of the row, only its hash.
import { describe, expect, it } from 'vitest';
import { issueLink } from './link';
import type { Rest } from './rest';

const CASE_ID = '22222222-2222-4222-8222-222222222222';
const ADVOCATE_ID = '33333333-3333-4333-8333-333333333333';
const OFFICER_ID = '44444444-4444-4444-8444-444444444444';

function fakeRest() {
  const rows: Record<string, unknown>[] = [];
  const rest = { insert: async (_table: string, row: Record<string, unknown>) => { rows.push(row); } } as unknown as Rest;
  return { rest, rows };
}

describe('issueLink and the officer who asked', () => {
  it('writes created_by when an officer is given', async () => {
    const { rest, rows } = fakeRest();
    const { token } = await issueLink(rest, { secret: 'a-long-made-up-test-secret-value-0123456789' }, { caseId: CASE_ID, advocateId: ADVOCATE_ID, createdBy: OFFICER_ID });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.created_by).toBe(OFFICER_ID);
    expect(JSON.stringify(rows[0])).not.toContain(token);
  });

  it('leaves created_by out when no officer is given or it is null', async () => {
    for (const createdBy of [undefined, null]) {
      const { rest, rows } = fakeRest();
      await issueLink(rest, { secret: 'a-long-made-up-test-secret-value-0123456789' }, { caseId: CASE_ID, advocateId: ADVOCATE_ID, createdBy });
      expect('created_by' in rows[0]!).toBe(false);
    }
  });
});
