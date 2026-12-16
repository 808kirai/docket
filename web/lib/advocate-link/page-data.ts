// What the advocate's answer page shows, read through the link. Reads only. The page shows the open
// payments and the last day from the notice; nothing here says what silence means (R03, R07).
import { connection } from 'next/server';
import { isOverdue } from '../rules/index';
import { LinkError } from './errors';
import { readLink, type LinkConfig } from './link';
import type { Rest } from './rest';
import { loadEffectiveNow } from '../ihadr/tracker';

export interface OpenLine {
  id: string;
  description: string;
  amountCents: number;
}

export type RespondPage =
  | { state: 'unknown' | 'used' | 'revoked' | 'expired' }
  | { state: 'nothing'; caseId: string }
  | { state: 'open'; caseId: string; lines: OpenLine[]; lastDay: string | null; pastLastDay: boolean };

/** The answer period's last day, as the notice gave it: the deadline row, if there is one. */
async function lastDayOf(rest: Rest, caseId: string): Promise<string | null> {
  const rows = await rest.select(
    'deadlines',
    `select=last_day&case_id=eq.${caseId}&kind=eq.advocate_response&status=in.(open,overdue)&order=created_at.desc&limit=1`,
  );
  const value = rows[0]?.last_day;
  return typeof value === 'string' ? value : null;
}

/**
 * The current time, read only once the request has started. With cacheComponents, reading the clock while the page
 * is prerendered is an error, so the page waits for the request first (`connection()`).
 */
async function requestTime(): Promise<Date> {
  await connection();
  return new Date();
}

export async function loadRespondPage(rest: Rest, config: LinkConfig, token: string, now?: Date): Promise<RespondPage> {
  const link = await readLink(rest, config, token);
  if (!link) return { state: 'unknown' };
  if (link.state !== 'open') return { state: link.state };

  const rows = await rest.select(
    'ledger_lines',
    `select=id,description,amount_cents&case_id=eq.${link.caseId}&status=in.(claimed,unanswered)&order=created_at.asc,id.asc`,
  );
  if (rows.length === 0) return { state: 'nothing', caseId: link.caseId };

  const lines: OpenLine[] = rows.map((row) => {
    const amount = Number(row.amount_cents);
    if (!Number.isSafeInteger(amount)) throw new LinkError('db_failed');
    return { id: String(row.id), description: String(row.description), amountCents: amount };
  });
  const lastDay = await lastDayOf(rest, link.caseId);
  // "Late" follows the demo clock, like the officer's view and the database; the link's own expiry stays on real time.
  const at = now ?? new Date(await loadEffectiveNow(rest, await requestTime()));
  return {
    state: 'open',
    caseId: link.caseId,
    lines,
    lastDay,
    pastLastDay: lastDay !== null && isOverdue(at.toISOString(), lastDay),
  };
}
