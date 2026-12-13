import { describe, expect, it } from 'vitest';
import type { Rest } from '../advocate-link/rest';
import { loadCase, listQueue } from './data';

const CASE_ID = '11111111-2222-3333-4444-555555555555';

/**
 * A fake rest whose reads wait at a gate the test opens. A read that is started is recorded at once, so after one turn
 * of the event loop `started` shows every read that went out before any of them came back. Sequential code would record
 * only the first read.
 */
function gatedRest(tables: Record<string, Record<string, unknown>[]> = {}, failing: string[] = []) {
  const started: string[] = [];
  let open!: () => void;
  const gate = new Promise<void>((resolve) => (open = resolve));
  const rest: Rest = {
    async select(table) {
      started.push(table);
      await gate;
      if (failing.includes(table)) throw new Error(`read failed: ${table}`);
      return tables[table] ?? [];
    },
    async insert() {},
    async rpc() {
      return null;
    },
  };
  return { rest, started, open };
}

const turn = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('the reads on the case page start together', () => {
  it('loadCase starts the case row and the four section reads before any of them returns', async () => {
    const { rest, started, open } = gatedRest({ cases: [{ id: CASE_ID, file_ref: 'ACC/2026/000001', status: 'awaiting_advocate' }] });
    const pending = loadCase(rest, CASE_ID);
    await turn();
    expect(started).toHaveLength(5);
    expect(started).toEqual(expect.arrayContaining(['cases', 'ai_suggestions', 'deadlines', 'drafts', 'audit_log']));
    open();
    const view = await pending;
    expect(view).toMatchObject({ id: CASE_ID, status: 'awaiting_advocate', unreadable: [] });
  });

  it('loadCase returns null for a missing case, and the section reads it started are discarded', async () => {
    const { rest, started, open } = gatedRest({ cases: [] });
    const pending = loadCase(rest, CASE_ID);
    await turn();
    expect(started).toContain('cases');
    open();
    await expect(pending).resolves.toBeNull();
  });

  it('loadCase keeps the unreadable sections in their fixed order, whichever read fails first', async () => {
    // The audit read fails first, and the suggestions read fails last. The order must still be suggestions, then audit.
    const rest: Rest = {
      async select(table) {
        if (table === 'ai_suggestions') {
          await turn();
          await turn();
          throw new Error('slow failure');
        }
        if (table === 'audit_log') throw new Error('fast failure');
        if (table === 'cases') return [{ id: CASE_ID, file_ref: 'ACC/2026/000001', status: 'awaiting_advocate' }];
        return [];
      },
      async insert() {},
      async rpc() {
        return null;
      },
    };
    const view = await loadCase(rest, CASE_ID);
    expect(view?.unreadable).toEqual(['suggestions', 'audit']);
  });

  it('the queue starts the open cases and the deadlines together', async () => {
    const { rest, started, open } = gatedRest({ cases: [], deadlines: [] });
    const pending = listQueue(rest);
    await turn();
    expect(started.sort()).toEqual(['cases', 'deadlines']);
    open();
    await expect(pending).resolves.toEqual([]);
  });
});
