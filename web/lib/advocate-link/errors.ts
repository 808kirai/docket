// Every error this package throws carries a code and nothing else. The message is the code, so a
// token, a hash, a key or a database text can never end up in a log or on a page.

/** Codes the database can raise for a link or an answer (migration 0011). */
export const DB_LINK_CODES = [
  'link_unknown', 'link_revoked', 'link_used', 'link_expired', 'case_not_open', 'nothing_to_answer',
  'lines_mismatch', 'bad_answer', 'evidence_unknown',
] as const;
export type DbLinkCode = (typeof DB_LINK_CODES)[number];

/** Codes this package raises itself, before or instead of asking the database. */
export const LOCAL_CODES = ['secret_missing', 'secret_too_short', 'single_use_required', 'bad_amount', 'bad_input', 'db_failed'] as const;
export type LocalCode = (typeof LOCAL_CODES)[number];

export type LinkCode = DbLinkCode | LocalCode;

export class LinkError extends Error {
  readonly code: LinkCode;
  /** For the server's log only: the HTTP status and the database's own error code (never its text). */
  readonly detail?: string;

  constructor(code: LinkCode, detail?: string) {
    super(code);
    this.name = 'LinkError';
    this.code = code;
    if (detail) this.detail = detail;
  }
}

export function isDbLinkCode(message: string): message is DbLinkCode {
  return (DB_LINK_CODES as readonly string[]).includes(message);
}
