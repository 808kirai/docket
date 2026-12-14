// The magic link, from the server's side: issue one, read its state for the page that opens it, and
// submit an answer through it. A GET never writes: opening a link (or a mail scanner doing it) uses nothing.
import { APP_SETTINGS } from '../config/app-settings';
import { buildAnswer, type AnswerInputT, type WireLine } from './answer';
import { LinkError } from './errors';
import { hashToken, isWellFormedToken, newToken } from './token';
import type { Rest } from './rest';

export interface LinkConfig {
  /** MAGIC_LINK_SECRET. Read by the caller from the environment and passed in. */
  secret: string;
  /** How long a new link works. Defaults to APP_SETTINGS.magicLinkTtlHours. */
  ttlHours?: number;
  /** Single use is a database rule. The web side refuses to run if the app setting turns it off. */
  singleUse?: boolean;
  now?: () => Date;
}

export type LinkState = 'open' | 'used' | 'revoked' | 'expired' | 'unknown';

export interface LinkRow {
  id: string;
  caseId: string;
  advocateId: string;
  state: LinkState;
  expiresAt: Date;
}

function resolved(config: LinkConfig) {
  const singleUse = config.singleUse ?? APP_SETTINGS.magicLinkSingleUse;
  if (!singleUse) throw new LinkError('single_use_required');
  return {
    secret: config.secret,
    ttlHours: config.ttlHours ?? APP_SETTINGS.magicLinkTtlHours,
    now: config.now ?? (() => new Date()),
  };
}

/**
 * Makes a link for one case and its advocate. The token is returned once and never stored. `createdBy` is the officer
 * who asked for it: the server writes with the service key, so the database cannot work that out itself (0024).
 */
export async function issueLink(
  rest: Rest,
  config: LinkConfig,
  target: { caseId: string; advocateId: string; createdBy?: string | null },
): Promise<{ token: string; expiresAt: Date }> {
  const settings = resolved(config);
  const token = newToken();
  const expiresAt = new Date(settings.now().getTime() + settings.ttlHours * 3_600_000);
  await rest.insert('advocate_links', {
    case_id: target.caseId,
    advocate_id: target.advocateId,
    token_hash: hashToken(token, settings.secret),
    expires_at: expiresAt.toISOString(),
    // Only when given: a link made without an officer (the e2e setup) keeps the column null, as before.
    ...(target.createdBy ? { created_by: target.createdBy } : {}),
  });
  return { token, expiresAt };
}

/** The state of a link as the page that opens it needs it. Reads only. */
export async function readLink(rest: Rest, config: LinkConfig, token: string): Promise<LinkRow | null> {
  const settings = resolved(config);
  if (!isWellFormedToken(token)) return null;
  const rows = await rest.select(
    'advocate_links',
    `select=id,case_id,advocate_id,expires_at,used_at,revoked_at&token_hash=eq.${hashToken(token, settings.secret)}&limit=1`,
  );
  const row = rows[0];
  if (!row) return null;
  return toLinkRow(row, settings.now());
}

/** The state at `now`: revoked and used win over expired, as the database checks them. */
export function stateAt(row: { expiresAt: Date; usedAt: Date | null; revokedAt: Date | null }, now: Date): LinkState {
  if (row.revokedAt) return 'revoked';
  if (row.usedAt) return 'used';
  if (now.getTime() >= row.expiresAt.getTime()) return 'expired';
  return 'open';
}

function toLinkRow(row: Record<string, unknown>, now: Date): LinkRow {
  const expiresAt = new Date(String(row.expires_at));
  const usedAt = row.used_at ? new Date(String(row.used_at)) : null;
  const revokedAt = row.revoked_at ? new Date(String(row.revoked_at)) : null;
  return {
    id: String(row.id),
    caseId: String(row.case_id),
    advocateId: String(row.advocate_id),
    state: stateAt({ expiresAt, usedAt, revokedAt }, now),
    expiresAt,
  };
}

export interface SubmitResult {
  responseId: string;
  late: boolean;
  replayed: boolean;
}

/**
 * Sends an answer through the link. The database checks the link again and writes everything in one
 * transaction (submit_advocate_response). This reads the open lines first so the amounts can be checked
 * here, and refuses a bad answer before any write.
 */
export async function submitAnswer(
  rest: Rest,
  config: LinkConfig,
  input: { token: string; submissionId: string; answer: unknown },
): Promise<SubmitResult> {
  const settings = resolved(config);
  if (!isWellFormedToken(input.token)) throw new LinkError('link_unknown');
  const hash = hashToken(input.token, settings.secret);

  // The state is not checked here: the database decides, and it also answers a repeat of the same
  // submission with the first answer (replayed), which a used link must still be able to do.
  const link = await readLink(rest, config, input.token);
  if (!link) throw new LinkError('link_unknown');

  // A used link has no open lines left to check against: its repeat is answered by the database.
  let amounts: Map<string, number> | null = null;
  if (link.state !== 'used') {
    const openLines = await rest.select(
      'ledger_lines',
      `select=id,amount_cents&case_id=eq.${link.caseId}&status=in.(claimed,unanswered)`,
    );
    amounts = new Map(openLines.map((row) => [String(row.id), Number(row.amount_cents)]));
  }

  const checked = buildAnswer(input.answer, amounts);
  const lines: WireLine[] = checked.lines;
  const documentIds: AnswerInputT['documentIds'] = checked.documentIds;

  const result = (await rest.rpc('submit_advocate_response', {
    p_token_hash: hash,
    p_submission_id: input.submissionId,
    p_statement: checked.statement,
    p_lines: lines,
    p_document_ids: documentIds,
  })) as { response_id?: string; late?: boolean; replayed?: boolean } | null;
  if (!result?.response_id) throw new LinkError('db_failed');
  return { responseId: result.response_id, late: result.late === true, replayed: result.replayed === true };
}
