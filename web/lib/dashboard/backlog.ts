// The case counts by status, read from the 0010 view dashboard_backlog. The view decides what is counted and
// whether a status is open; this code only reads the rows it returns, in the order the view gives them.
import type { Rest } from '../advocate-link/rest';

export interface BacklogRow {
  status: string;
  case_count: number;
  is_open: boolean;
}

export const BACKLOG_COLUMNS = ['status', 'case_count', 'is_open'] as const;

export async function loadBacklog(rest: Rest): Promise<BacklogRow[]> {
  const rows = await rest.select('dashboard_backlog', 'select=status,case_count,is_open&order=status');
  return rows as unknown as BacklogRow[];
}
