// The web app's call to the statement parser (docsvc: POST /parse/mpesa and /parse/bank). Server-only: it reads
// DOCSVC_URL and DOCSVC_SHARED_SECRET from the environment. The statement password goes in the request body and
// nowhere else: not in a log, not in an error, not in the result. A failure is a code, never the parser's text.
import { z } from 'zod';
import { APP_SETTINGS } from '../config/app-settings';

export type StatementKind = 'mpesa' | 'bank';

/** The codes the parser can send, passed through; plus the three ours. Anything else becomes docsvc_failed. */
const PARSER_CODES = [
  'password_needed', 'wrong_password', 'not_a_pdf', 'file_too_large', 'too_many_pages', 'no_text_layer',
  'layout_not_recognised', 'parse_timeout', 'internal_error',
] as const;
export type DocsvcCode = (typeof PARSER_CODES)[number] | 'docsvc_not_available' | 'docsvc_failed';

/** One row as docsvc prints it. The fields are the ones saved to extracted_transactions. */
const ParsedRow = z.object({
  row_no: z.number().int().positive(),
  receipt_no: z.string().nullable(),
  occurred_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  completed_at: z.string().nullable(),
  details: z.string(),
  status: z.string().nullable(),
  paid_in_cents: z.number().int().nonnegative(),
  withdrawn_cents: z.number().int().nonnegative(),
  balance_cents: z.number().int().nullable(),
  counterparty: z.string().nullable(),
});

/** The part of docsvc's ParseResult the upload shows. Everything else is ignored, not stored. */
export const ParsedStatement = z.object({
  rows: z.array(ParsedRow),
  skipped_rows: z.array(ParsedRow),
  order: z.enum(['newest_first', 'oldest_first']).nullable(),
  reconciled: z.boolean(),
  first_mismatch_row_no: z.number().int().nullable(),
  broken_row_nos: z.array(z.number().int()),
  checked_links: z.number().int().nonnegative(),
  totals_match: z.boolean().nullable(),
});
export type ParsedStatement = z.infer<typeof ParsedStatement>;

export interface DocsvcOptions {
  url: string | undefined; // DOCSVC_URL
  secret: string | undefined; // DOCSVC_SHARED_SECRET
  fetch?: typeof fetch;
}

export type ParseOutcome = { ok: true; statement: ParsedStatement } | { ok: false; code: DocsvcCode };

export function docsvcOptionsFromEnv(env: Record<string, string | undefined> = process.env): DocsvcOptions {
  return { url: env.DOCSVC_URL, secret: env.DOCSVC_SHARED_SECRET };
}

/** Sends one statement to the parser. `password` is optional and is sent only when given. */
export async function parseStatement(
  options: DocsvcOptions,
  kind: StatementKind,
  file: Uint8Array,
  password: string | null,
): Promise<ParseOutcome> {
  if (!options.url?.trim() || !options.secret?.trim()) return { ok: false, code: 'docsvc_not_available' };
  const form = new FormData();
  form.set('file', new Blob([file as BlobPart], { type: 'application/pdf' }), 'statement.pdf');
  if (password) form.set('password', password);

  const fetchFn = options.fetch ?? fetch;
  let response: Response;
  try {
    response = await fetchFn(`${options.url.replace(/\/+$/, '')}/parse/${kind}`, {
      method: 'POST',
      headers: { 'x-docsvc-secret': options.secret },
      body: form,
      signal: AbortSignal.timeout(APP_SETTINGS.docsvcTimeoutSeconds * 1000),
    });
  } catch {
    return { ok: false, code: 'docsvc_not_available' };
  }

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: { code?: unknown } } | null;
    const code = body?.error?.code;
    return { ok: false, code: (PARSER_CODES as readonly string[]).includes(String(code)) ? (code as DocsvcCode) : 'docsvc_failed' };
  }

  const parsed = ParsedStatement.safeParse(await response.json().catch(() => null));
  if (!parsed.success) return { ok: false, code: 'docsvc_failed' };
  return { ok: true, statement: parsed.data };
}
