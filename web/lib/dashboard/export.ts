// Records one export in report_exports (0010): the report name, the time, and how many rows were given.
// It holds no rows and no personal data. The insert runs as the signed-in user, which migration 0010 allows.
import type { Rest } from '../advocate-link/rest';

export async function logExport(rest: Rest, report: string, rowCount: number, at: Date = new Date()): Promise<void> {
  await rest.insert('report_exports', { report, as_of: at.toISOString(), row_count: rowCount });
}
