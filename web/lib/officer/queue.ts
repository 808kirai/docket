// The officer's queue: the cases waiting for an officer, overdue first, then by the earliest due time.
// Only the reference and the status are shown in the list. No name, phone or number leaves this file.
export interface QueueRow {
  caseId: string;
  reference: string;
  status: string;
  /** The earliest open deadline's expiry (UTC ISO), or null. */
  dueAt: string | null;
  overdue: boolean;
}

export function queueOrder(rows: readonly QueueRow[]): QueueRow[] {
  return [...rows].sort((a, b) => {
    if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
    if (a.dueAt === b.dueAt) return a.reference.localeCompare(b.reference);
    if (a.dueAt === null) return 1;
    if (b.dueAt === null) return -1;
    return a.dueAt.localeCompare(b.dueAt);
  });
}
