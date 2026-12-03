// The "check my case" USSD menu. Africa's Talking sends the whole menu path in `text` on each request
// ("1*ACC/2026/000001*123456"), so no session store is needed. The reply starts with CON (ask more) or
// END (finish). A wrong reference, a wrong PIN, a malformed PIN and a missing case all get the same
// answer, so the reply never says which part failed. The PIN is never echoed and never logged.
import { t, type Lang, type MessageKey } from '../i18n';
import { attemptKey, type AttemptLimiter } from './attempts';
import { type CaseStatus } from './status';

export interface UssdDeps {
  /** The case id for a reference and PIN, or null (check_tracking_pin). */
  checkPin(fileRef: string, pin: string): Promise<string | null>;
  /** The status and language of a case, or null. */
  getCase(caseId: string): Promise<{ status: CaseStatus; language: Lang } | null>;
  limiter: AttemptLimiter;
}

const REF = /^ACC\/\d{4}\/\d{6}$/;
const PIN = /^\d{6}$/;

const en = (key: string) => t('en', key as MessageKey);

function end(lang: Lang, key: string, vars: Record<string, string> = {}): string {
  return `END ${fill(t(lang, key as MessageKey), vars)}`;
}

function con(lang: Lang, key: string): string {
  return `CON ${t(lang, key as MessageKey)}`;
}

function fill(text: string, vars: Record<string, string>): string {
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => vars[name] ?? whole);
}

export async function ussdReply(text: string, phone: string, deps: UssdDeps): Promise<string> {
  const parts = text === '' ? [] : text.split('*');
  if (parts.length === 0) return `CON ${en('channel.ussd.menu')}`;
  if (parts[0] !== '1') return end('en', 'channel.ussd.invalid');
  if (parts.length === 1) return con('en', 'channel.ussd.ask_ref');
  if (parts.length === 2) return con('en', 'channel.ussd.ask_pin');
  if (parts.length > 3) return end('en', 'channel.ussd.invalid');

  const [, ref, pin] = parts as [string, string, string];
  const keys = [attemptKey('ref', ref), attemptKey('phone', phone)];
  if (deps.limiter.isLocked(keys)) return end('en', 'channel.ussd.locked');
  // Reserve this try before the database is asked. The check and the reservation run with no await
  // between them, so parallel requests cannot all pass the check first. A success gives the try back.
  deps.limiter.recordFailure(keys);

  const found = REF.test(ref) && PIN.test(pin) ? await deps.checkPin(ref, pin) : null;
  const c = found ? await deps.getCase(found) : null;
  if (!c) return end('en', 'channel.ussd.not_found');
  deps.limiter.undo(keys);
  return end(c.language, 'channel.ussd.found', { ref, status: t(c.language, `channel.status.${c.status}` as MessageKey) });
}
