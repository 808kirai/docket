// The staff session is two httpOnly cookies: the access token and the refresh token. Nothing is kept in
// the browser's storage or in a URL. The cookie lifetime is the app setting staffSessionHours.
import { APP_SETTINGS } from '../config/app-settings';

export const ACCESS_COOKIE = 'staff_access';
export const REFRESH_COOKIE = 'staff_refresh';

export interface SessionTokens {
  accessToken: string;
  refreshToken: string;
  /** Epoch milliseconds when the access token stops being accepted. */
  expiresAt: number;
}

export function cookieOptions(production: boolean): {
  httpOnly: true; sameSite: 'lax'; secure: boolean; path: '/'; maxAge: number;
} {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: production,
    path: '/',
    maxAge: APP_SETTINGS.staffSessionHours * 3600,
  };
}

/** The payload's exp claim, read without checking the signature. Only used to decide when to refresh:
 * authorisation always asks the auth service again (see guard.ts). */
export function accessTokenExpiry(token: string): number | null {
  const part = token.split('.')[1];
  if (!part) return null;
  try {
    const payload = JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as { exp?: unknown };
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

/** True when the access token is missing, unreadable, or expires within the margin. */
export function needsRefresh(accessToken: string | undefined, now: number, marginMs = 60_000): boolean {
  if (!accessToken) return true;
  const expiry = accessTokenExpiry(accessToken);
  return expiry === null || expiry - now <= marginMs;
}

/** The request's cookie header with the two session cookies replaced (or removed when the value is null). */
export function withSessionCookies(cookieHeader: string, values: { access: string | null; refresh: string | null }): string {
  const kept = cookieHeader
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && !part.startsWith(`${ACCESS_COOKIE}=`) && !part.startsWith(`${REFRESH_COOKIE}=`));
  if (values.access !== null) kept.push(`${ACCESS_COOKIE}=${values.access}`);
  if (values.refresh !== null) kept.push(`${REFRESH_COOKIE}=${values.refresh}`);
  return kept.join('; ');
}
