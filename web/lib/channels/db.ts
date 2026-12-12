// The database calls the channels need, through PostgREST with the service key (server only). Errors
// never carry the response body, a number or a PIN. Only the names of missing env variables are named.
import { APP_SETTINGS } from '../config/app-settings';
import { type Lang } from '../i18n';
import { AttemptLimiter } from './attempts';
import { isCaseStatus, type CaseStatus } from './status';
import { type UssdDeps } from './ussd';
import { type NotificationRow } from './notify';

export interface ServiceEnv {
  url: string;
  key: string;
}

export function serviceEnv(source: Record<string, string | undefined> = process.env): ServiceEnv {
  const url = source.NEXT_PUBLIC_SUPABASE_URL;
  const key = source.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('channels: missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
  return { url, key };
}

const CASE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function rest(env: ServiceEnv, path: string, init: RequestInit = {}): Promise<unknown> {
  const response = await fetch(`${env.url}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: env.key,
      Authorization: `Bearer ${env.key}`,
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  });
  if (!response.ok) throw new Error(`channels: database call failed (${response.status})`);
  const text = await response.text();
  return text === '' ? null : JSON.parse(text);
}

export function checkTrackingPinRpc(env: ServiceEnv) {
  return async (fileRef: string, pin: string): Promise<string | null> => {
    const id = await rest(env, 'rpc/check_tracking_pin', {
      method: 'POST',
      body: JSON.stringify({ p_file_ref: fileRef, p_pin: pin }),
    });
    return typeof id === 'string' && CASE_ID.test(id) ? id : null;
  };
}

/** The language a case is shown and messaged in. Sheng is shown in Kiswahili on every channel (a display choice, not a
 * legal rule); anything else that is not Kiswahili is English. */
export function displayLanguage(language: string): Lang {
  return language === 'sw' || language === 'sheng' ? 'sw' : 'en';
}

export function getCaseRpc(env: ServiceEnv) {
  return async (caseId: string): Promise<{ status: CaseStatus; language: Lang } | null> => {
    if (!CASE_ID.test(caseId)) return null;
    const rows = (await rest(env, `cases?id=eq.${caseId}&select=status,language`)) as { status: string; language: string }[];
    const row = rows[0];
    if (!row || !isCaseStatus(row.status)) return null;
    return { status: row.status, language: displayLanguage(row.language) };
  };
}

export function insertNotificationRpc(env: ServiceEnv) {
  return async (row: NotificationRow): Promise<void> => {
    await rest(env, 'notifications', { method: 'POST', body: JSON.stringify(row), headers: { Prefer: 'return=minimal' } });
  };
}

/** The USSD limiter is per server process (see attempts.ts for the gap). */
export const ussdLimiter = new AttemptLimiter(
  APP_SETTINGS.ussdMaxPinAttempts,
  APP_SETTINGS.ussdAttemptWindowMinutes * 60_000,
);

/** The database is read only when a PIN is checked, so the menu works without it. */
export function ussdDeps(env?: ServiceEnv): UssdDeps {
  return {
    checkPin: async (fileRef, pin) => checkTrackingPinRpc(env ?? serviceEnv())(fileRef, pin),
    getCase: async (caseId) => getCaseRpc(env ?? serviceEnv())(caseId),
    limiter: ussdLimiter,
  };
}
