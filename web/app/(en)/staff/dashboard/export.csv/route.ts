// The case counts by status as CSV, for senior officers and the Commissioner. The rows are the view's rows as
// they are. The export is logged first (report_exports); if the log fails, nothing is sent.
import { requireStaff } from '../../../../../lib/staff/require';
import { officerRest } from '../../../../../lib/officer/server';
import { loadBacklog, BACKLOG_COLUMNS } from '../../../../../lib/dashboard/backlog';
import { logExport } from '../../../../../lib/dashboard/export';
import { toCsv } from '../../../../../lib/dashboard/csv';
import { DASHBOARD_ROLES } from '../roles';

export async function GET() {
  const staff = await requireStaff('en', '/staff/dashboard/export.csv', DASHBOARD_ROLES);
  if (staff.status !== 'ok') return new Response('forbidden', { status: 403 });
  try {
    const rest = await officerRest();
    const rows = await loadBacklog(rest);
    await logExport(rest, 'dashboard_backlog', rows.length);
    return new Response(toCsv(BACKLOG_COLUMNS, rows), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="dashboard-backlog.csv"',
        'Cache-Control': 'no-store',
      },
    });
  } catch {
    return new Response('unavailable', { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
