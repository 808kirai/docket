// SMS texts, in the complainant's (or advocate's) language. The text is fixed; only the case
// reference, a date (dd/mm/yyyy) and the status words are filled in. No model writes these (plan: the
// LLM is only for longer summaries). Every string lives in en.json and sw.json (CLAUDE.md).
import { t, type Lang, type MessageKey } from '../i18n';
import { type CaseStatus } from './status';

/** The template codes WP11 queues (origin/wp11-timers: reminder_50, reminder_90, deadline_moved), plus the status SMS. */
export type SmsCode = 'reminder_50' | 'reminder_90' | 'deadline_moved' | 'status';

export interface SmsVars {
  ref: string; // ACC/YYYY/NNNNNN
  date?: string; // YYYY-MM-DD, as stored; shown as dd/mm/yyyy
  status?: CaseStatus;
}

const REF = /^ACC\/\d{4}\/\d{6}$/;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function formatDate(iso: string): string {
  const m = ISO_DATE.exec(iso);
  if (!m) throw new Error('template: date must be YYYY-MM-DD');
  return `${m[3]}/${m[2]}/${m[1]}`;
}

/** The text of one SMS. Throws when a value is missing or malformed, and when a placeholder is left unfilled. */
export function renderSms(lang: Lang, code: SmsCode, vars: SmsVars): string {
  if (!REF.test(vars.ref)) throw new Error('template: bad reference');
  const fill: Record<string, string> = { ref: vars.ref };
  if (code === 'status') {
    if (!vars.status) throw new Error('template: status is needed');
    fill.status = t(lang, `channel.status.${vars.status}` as MessageKey);
  } else {
    if (!vars.date) throw new Error('template: date is needed');
    fill.date = formatDate(vars.date);
  }
  const key = `channel.sms.${code === 'status' ? 'status' : code}` as MessageKey;
  const text = t(lang, key).replace(/\{(\w+)\}/g, (whole, name: string) => fill[name] ?? whole);
  if (/[{}]/.test(text)) throw new Error('template: a placeholder is not filled');
  return text;
}

/**
 * The language an SMS is sent in. A complainant's status SMS uses the case language. Reminders and deadline
 * notices go to the advocate, who has no stored language yet, so they are sent in English.
 * GAP: an advocate language preference is needed (then reminders can follow it).
 */
export function smsLanguage(code: SmsCode, caseLanguage: Lang): Lang {
  return code === 'status' ? caseLanguage : 'en';
}

/** The notifications.template value for a status SMS: one code per status, so the audit says which. */
export function statusTemplateCode(status: CaseStatus): string {
  return `status_${status}`;
}
