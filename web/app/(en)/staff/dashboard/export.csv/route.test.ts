// The dashboard CSV route: who may download it, that the export is logged before anything is sent, and the
// headers. The staff check, the database and the log are faked.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls = vi.hoisted(() => ({ order: [] as string[], selects: [] as string[], inserts: [] as { table: string; row: Record<string, unknown> }[] }));
const state = vi.hoisted(() => ({ staff: { status: 'ok', userId: 'u1', role: 'senior_officer' } as Record<string, unknown>, logFails: false }));

vi.mock('../../../../../lib/staff/require', () => ({
  requireStaff: async () => state.staff,
}));
vi.mock('../../../../../lib/officer/server', () => ({
  officerRest: async () => ({
    select: async (table: string, query: string) => {
      calls.order.push('select');
      calls.selects.push(`${table}?${query}`);
      return [{ status: 'received', case_count: 2, is_open: true }];
    },
    insert: async (table: string, row: Record<string, unknown>) => {
      calls.order.push('insert');
      if (state.logFails) throw new Error('log unavailable');
      calls.inserts.push({ table, row });
    },
  }),
}));

import { GET } from './route';
import { DASHBOARD_ROLES } from '../roles';

beforeEach(() => {
  calls.order.length = 0;
  calls.selects.length = 0;
  calls.inserts.length = 0;
  state.staff = { status: 'ok', userId: 'u1', role: 'senior_officer' };
  state.logFails = false;
});

describe('GET /staff/dashboard/export.csv', () => {
  it('refuses a role that is not allowed: 403, and the database is not asked', async () => {
    state.staff = { status: 'forbidden' };
    const res = await GET();
    expect(res.status).toBe(403);
    expect(calls.selects).toEqual([]);
    expect(calls.inserts).toEqual([]);
    expect(await res.text()).not.toContain('status,case_count');
  });

  it('logs the export before the CSV is returned, and records the report and the row count', async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    expect(calls.order).toEqual(['select', 'insert']);
    expect(calls.inserts[0]).toMatchObject({ table: 'report_exports', row: { report: 'dashboard_backlog', row_count: 1 } });
  });

  it('sends no CSV when the export cannot be logged: 503 and no counts in the body', async () => {
    state.logFails = true;
    const res = await GET();
    expect(res.status).toBe(503);
    const text = await res.text();
    expect(text).toBe('unavailable');
    expect(text).not.toContain('status,case_count');
    expect(res.headers.get('content-type')).not.toBe('text/csv; charset=utf-8');
  });

  it('answers with the CSV, as an attachment, text/csv, and never cached', async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="dashboard-backlog.csv"');
    expect(await res.text()).toBe('status,case_count,is_open\r\nreceived,2,true\r\n');
  });

  it('asks the database for exactly the view\'s columns, in status order', async () => {
    await GET();
    expect(calls.selects).toEqual(['dashboard_backlog?select=status,case_count,is_open&order=status']);
  });
});

describe('who may download the counts', () => {
  it('is exactly the senior officer and the Commissioner', () => {
    expect([...DASHBOARD_ROLES]).toEqual(['senior_officer', 'commissioner']);
  });
});
