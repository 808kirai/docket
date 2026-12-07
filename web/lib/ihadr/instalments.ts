// An instalment is missed when it is not paid by its due instant plus the grace days (APP_SETTINGS.instalmentGraceDays,
// a product choice). The database does the same sum in app.reopen_missed_instalments (db/migrations/0012_ihadr.sql).
const DAY_MS = 86_400_000;

/** The instant an instalment counts as missed: due_at plus the grace days. ISO instants in, ISO instant out. */
export function missedAt(dueAt: string, graceDays: number): string {
  if (!Number.isSafeInteger(graceDays) || graceDays < 0) throw new RangeError('Grace days is a whole number, zero or more');
  const due = Date.parse(dueAt);
  if (Number.isNaN(due)) throw new RangeError('Not a date');
  return new Date(due + graceDays * DAY_MS).toISOString();
}

/** True when the instalment is unpaid at `now` and `now` is at or after its missed instant. */
export function isMissed(input: { dueAt: string; paidAt: string | null }, now: string, graceDays: number): boolean {
  if (input.paidAt !== null) return false;
  return Date.parse(now) >= Date.parse(missedAt(input.dueAt, graceDays));
}
