// Which words a refused or failed public-form request shows. Shared by the intake form and the tracker form.
// A refusal by the rate limit says to wait and try again; it is never shown as a legal requirement.
import type { MessageKey } from '../i18n';

/** The error code the intake routes return with HTTP 429. */
export const RATE_LIMITED_CODE = 'rate_limited';
export const RATE_LIMITED_KEY: MessageKey = 'form.tooManyTries';

/** The words for a save that did not go through, from the route's error code. */
export function saveErrorKey(code: string): MessageKey {
  if (code === 'not_ready') return 'intake.saveNotReady';
  if (code === RATE_LIMITED_CODE) return RATE_LIMITED_KEY;
  return 'intake.saveError';
}

/** The words for a chat turn that did not go through, from the HTTP status (0 when the request itself failed). */
export function turnErrorKey(status: number): MessageKey {
  return status === 429 ? RATE_LIMITED_KEY : 'intake.turnError';
}

/** The words for a working-copy PDF that did not come, from the HTTP status (0 when the request itself failed). */
export function pdfErrorKey(status: number): MessageKey {
  return status === 429 ? RATE_LIMITED_KEY : 'intake.pdfError';
}
