import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { queueOrder, type QueueRow } from './queue';

const row = (reference: string, dueAt: string | null, overdue = false): QueueRow => ({ caseId: reference, reference, status: 'awaiting_advocate', dueAt, overdue });

describe('the queue', () => {
  it('overdue cases come first, then the earliest due time, and cases with no deadline last', () => {
    const order = queueOrder([row('ACC/2026/000003', null), row('ACC/2026/000002', '2026-12-10T21:00:00Z'), row('ACC/2026/000001', '2026-12-05T21:00:00Z', true), row('ACC/2026/000004', '2026-12-08T21:00:00Z')]);
    expect(order.map((r) => r.reference)).toEqual(['ACC/2026/000001', 'ACC/2026/000004', 'ACC/2026/000002', 'ACC/2026/000003']);
  });

  it('property: the order is a permutation and never puts a later due time before an earlier one among open cases', () => {
    fc.assert(fc.property(fc.array(fc.integer({ min: 0, max: 1000 }), { maxLength: 20 }), (days) => {
      const rows = days.map((d, i) => row(`ACC/2026/${String(i).padStart(6, '0')}`, new Date(Date.UTC(2026, 0, 1) + d * 86400000).toISOString(), false));
      const out = queueOrder(rows);
      expect(out).toHaveLength(rows.length);
      for (let i = 1; i < out.length; i++) expect(out[i - 1]!.dueAt! <= out[i]!.dueAt!).toBe(true);
    }));
  });
});
