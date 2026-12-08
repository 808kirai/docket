// The counts by status (0010 dashboard_backlog) and their CSV. The rows are written as given; the export is logged.
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { csvCell, toCsv } from './csv';
import { BACKLOG_COLUMNS, loadBacklog } from './backlog';
import { logExport } from './export';
import type { Rest } from '../advocate-link/rest';

describe('CSV cells', () => {
  it('writes plain values as they are, and booleans as true or false', () => {
    expect(csvCell('received')).toBe('received');
    expect(csvCell(12)).toBe('12');
    expect(csvCell(true)).toBe('true');
    expect(csvCell(null)).toBe('');
  });

  it('quotes a cell with a comma, a quote or a line break, and doubles the quotes', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "no"')).toBe('"say ""no"""');
    expect(csvCell('line\nbreak')).toBe('"line\nbreak"');
  });

  it('stops a spreadsheet running a formula: a leading = + - @ tab or return is marked', () => {
    expect(csvCell('=1+1')).toBe("'=1+1");
    expect(csvCell('+SUM(A1)')).toBe("'+SUM(A1)");
    expect(csvCell('-2')).toBe("'-2");
    expect(csvCell('@cmd')).toBe("'@cmd");
  });

  it('never returns a cell that starts with a formula character unmarked (property)', () => {
    fc.assert(fc.property(fc.string(), (s) => {
      const cell = csvCell(s).replace(/^"|"$/g, '');
      expect(/^[=+\-@\t\r]/.test(cell) && !cell.startsWith("'")).toBe(false);
    }));
  });
});

describe('the CSV file', () => {
  it('has the header and one line per row, CRLF, in the order given', () => {
    const rows = [
      { status: 'received', case_count: 3, is_open: true },
      { status: 'advised_to_court', case_count: 0, is_open: false },
    ];
    expect(toCsv(BACKLOG_COLUMNS, rows)).toBe('status,case_count,is_open\r\nreceived,3,true\r\nadvised_to_court,0,false\r\n');
  });

  it('writes the rows as they are: a count is never added to or changed', () => {
    const rows = [{ status: 'received', case_count: 7, is_open: true }];
    expect(toCsv(BACKLOG_COLUMNS, rows).split('\r\n')[1]).toBe('received,7,true');
  });
});

describe('the export log', () => {
  it('records the report name, the time and the row count, and nothing else', async () => {
    const inserted: { table: string; row: Record<string, unknown> }[] = [];
    const rest = {
      insert: async (table: string, row: Record<string, unknown>) => { inserted.push({ table, row }); },
    } as unknown as Rest;
    await logExport(rest, 'dashboard_backlog', 9, new Date('2026-12-08T10:00:00Z'));
    expect(inserted).toEqual([{ table: 'report_exports', row: { report: 'dashboard_backlog', as_of: '2026-12-08T10:00:00.000Z', row_count: 9 } }]);
  });
});

describe('the counts', () => {
  it('reads the view and passes its rows on in the order it gives them', async () => {
    const seen: string[] = [];
    const rest = {
      select: async (table: string, query: string) => { seen.push(`${table}?${query}`); return [{ status: 'received', case_count: 2, is_open: true }]; },
    } as unknown as Rest;
    const rows = await loadBacklog(rest);
    expect(seen[0]).toBe('dashboard_backlog?select=status,case_count,is_open&order=status');
    expect(rows).toEqual([{ status: 'received', case_count: 2, is_open: true }]);
  });

  it('says senior officers and the Commissioner in the refused message, in both languages', async () => {
    const { t } = await import('../i18n');
    expect(t('en', 'dashboard.forbidden')).toMatch(/senior officers and the Commissioner/);
    expect(t('sw', 'dashboard.forbidden')).toMatch(/maafisa wakuu/);
  });
});
