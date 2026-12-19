// The rate limit shared by every server instance: each request is counted in the database (public.hit_rate_limit,
// db/migrations/0028_rate_limits.sql), so a limit holds however many instances Vercel runs. Server only.
//
// No personal data leaves this file: an IP address or a file reference is turned into a keyed hash (HMAC-SHA256 with
// a server secret) before the database sees it. The limits are APP SETTINGS (lib/config/app-settings.ts), not law.
//
// FAIL OPEN: if the secret or the database settings are missing, or the database call fails or is slow, the request
// is allowed and one line with codes only is logged. A database hiccup must never block a complainant.
import { createHmac } from 'node:crypto';
import { APP_SETTINGS } from '../config/app-settings';

export type RateKind = 'track_ref' | 'track_ip' | 'intake_save_ip' | 'intake_turn_ip' | 'intake_pdf_ip' | 'staff_signin_ip';

/** How many requests each kind may make in one window. */
export const RATE_LIMITS: Record<RateKind, number> = {
  track_ref: APP_SETTINGS.trackChecksPerRef,
  track_ip: APP_SETTINGS.trackChecksPerIp,
  intake_save_ip: APP_SETTINGS.intakeSavesPerIp,
  intake_turn_ip: APP_SETTINGS.intakeTurnsPerIp,
  intake_pdf_ip: APP_SETTINGS.intakePdfsPerIp,
  staff_signin_ip: APP_SETTINGS.staffSignInsPerIp,
};

export const RATE_WINDOW_SECONDS = APP_SETTINGS.rateLimitWindowMinutes * 60;

/** The key used when the request carries no client address. Everyone without one shares it. */
export const NO_IP = 'no-ip';

const MIN_SECRET_LENGTH = 32;

/** The secret for the keyed hash: RATE_LIMIT_SECRET, or MAGIC_LINK_SECRET when that is not set. Null when neither is long enough. */
export function rateSecret(env: Record<string, string | undefined> = process.env): string | null {
  const secret = env.RATE_LIMIT_SECRET || env.MAGIC_LINK_SECRET;
  return secret && secret.length >= MIN_SECRET_LENGTH ? secret : null;
}

/** The key the database stores: the kind, then a keyed hash of the value. The kind is part of the hash input too. */
export function rateKey(kind: RateKind, value: string, secret: string): string {
  const digest = createHmac('sha256', secret).update(`rate-limit\u0000${kind}\u0000${value}`, 'utf8').digest('hex');
  return `${kind}:${digest}`;
}

/** The client's address as Vercel passes it: the first x-forwarded-for entry, else x-real-ip, else NO_IP. */
export function clientIp(headers: Pick<Headers, 'get'>): string {
  const forwarded = headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  if (forwarded) return forwarded.slice(0, 64);
  const real = headers.get('x-real-ip')?.trim();
  if (real) return real.slice(0, 64);
  return NO_IP;
}

export interface RateCheck {
  kind: RateKind;
  value: string;
}

export interface RateDeps {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
}

/** One line, codes only: never the key, the value, an address or a reference. */
function logFailOpen(kind: RateKind, code: string): void {
  console.warn(`rate limit: check failed, request allowed (${kind}; ${code})`);
}

async function hitOne(check: RateCheck, deps: RateDeps): Promise<boolean> {
  const env = deps.env ?? process.env;
  const secret = rateSecret(env);
  if (!secret) {
    logFailOpen(check.kind, 'secret_missing');
    return true;
  }
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    logFailOpen(check.kind, 'not_configured');
    return true;
  }
  try {
    const response = await (deps.fetchImpl ?? fetch)(`${url.replace(/\/$/, '')}/rest/v1/rpc/hit_rate_limit`, {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        p_key: rateKey(check.kind, check.value, secret),
        p_limit: RATE_LIMITS[check.kind],
        p_window_seconds: RATE_WINDOW_SECONDS,
      }),
      signal: AbortSignal.timeout(APP_SETTINGS.rateLimitTimeoutSeconds * 1000),
    });
    if (!response.ok) {
      logFailOpen(check.kind, `http_${response.status}`);
      return true;
    }
    const answer: unknown = await response.json();
    if (typeof answer !== 'boolean') {
      logFailOpen(check.kind, 'bad_reply');
      return true;
    }
    return answer;
  } catch (error) {
    logFailOpen(check.kind, error instanceof Error && error.name === 'TimeoutError' ? 'timeout' : 'network');
    return true;
  }
}

/**
 * Counts one request against every check, all at once, and says whether all of them allow it.
 * Every check is counted even when another one refuses.
 */
export async function allowRequest(checks: RateCheck[], deps: RateDeps = {}): Promise<boolean> {
  const answers = await Promise.all(checks.map((check) => hitOne(check, deps)));
  return answers.every(Boolean);
}
