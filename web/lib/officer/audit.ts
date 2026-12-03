// The audit view. It shows when, what table and action, and the role that acted. The before and after
// values are not shown here: the log masks personal columns, and this view does not need them.
export interface AuditRow {
  created_at: string;
  action: string;
  entity: string;
  actor_db_role: string | null;
  case_id: string | null;
}

export interface AuditLine {
  at: string;
  action: string;
  entity: string;
  actorRole: string;
}

export function auditLines(rows: readonly AuditRow[]): AuditLine[] {
  return rows
    .map((r) => ({ at: r.created_at, action: r.action, entity: r.entity, actorRole: r.actor_db_role ?? 'unknown' }))
    .sort((a, b) => a.at.localeCompare(b.at));
}
