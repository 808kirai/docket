// What a failed server action may write to the log: the kind of error and its code. Never a message, a value, an id, a
// prompt, an answer or a key, because any of those can name a person.
import { LinkError } from './advocate-link/errors';
import { TimerError } from './timers/types';

const CODE = /^[a-z_]{3,60}$/;
const NAME = /^[A-Za-z]{1,40}$/;

/** DatabaseRefusal and DuplicateRowError are known by their names, so this file does not load the REST client. */
export function failureCause(error: unknown): string {
  if (error instanceof LinkError) return error.detail ? `link ${error.code} (${error.detail})` : `link ${error.code}`;
  if (error instanceof TimerError) return `timer ${error.code}`;
  if (!(error instanceof Error)) return 'unknown';
  if (error.name === 'DuplicateRowError') return 'duplicate row';
  const code = (error as { code?: unknown }).code;
  if (error.name === 'DatabaseRefusal' && typeof code === 'string' && CODE.test(code)) return `refused ${code}`;
  return NAME.test(error.name) ? `unexpected ${error.name}` : 'unknown';
}
