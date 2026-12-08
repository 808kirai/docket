// Supabase Auth (GoTrue) over plain fetch, with the public anon key. Used for sign-in, refresh, sign-out
// and "who is this token". Errors carry a StaffCode only; the auth service's text is never kept.
import { z } from 'zod';
import { StaffError } from './errors';
import type { SessionTokens } from './session';

export interface AuthOptions {
  url: string; // NEXT_PUBLIC_SUPABASE_URL
  anonKey: string; // NEXT_PUBLIC_SUPABASE_ANON_KEY
  fetch?: typeof fetch;
  now?: () => number;
}

const Email = z.email().max(254);

interface TokenBody { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown }

function toSession(body: unknown, now: number): SessionTokens {
  const data = body as TokenBody | null;
  if (!data || typeof data.access_token !== 'string' || typeof data.refresh_token !== 'string') throw new StaffError('auth_failed');
  const seconds = typeof data.expires_in === 'number' ? data.expires_in : 3600;
  return { accessToken: data.access_token, refreshToken: data.refresh_token, expiresAt: now + seconds * 1000 };
}

export function createAuth({ url, anonKey, fetch: fetchFn, now = () => Date.now() }: AuthOptions) {
  const base = url.replace(/\/+$/, '');
  const headers = (bearer?: string) => ({
    apikey: anonKey,
    'Content-Type': 'application/json',
    ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
  });

  async function send(path: string, init: { method: 'GET' | 'POST'; bearer?: string; body?: unknown }): Promise<Response> {
    try {
      return await (fetchFn ?? fetch)(`${base}/auth/v1/${path}`, {
        method: init.method,
        headers: headers(init.bearer),
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      });
    } catch {
      throw new StaffError('auth_failed');
    }
  }

  return {
    /** Signs in with email and password. A wrong password and an unknown email give the same error. */
    async signIn(email: string, password: string): Promise<SessionTokens> {
      const parsed = Email.safeParse(email);
      if (!parsed.success || password.length === 0 || password.length > 512) throw new StaffError('invalid_credentials');
      const response = await send('token?grant_type=password', { method: 'POST', body: { email: parsed.data, password } });
      if (response.status === 400 || response.status === 401 || response.status === 403) throw new StaffError('invalid_credentials');
      // Too many tries: the service asks for a pause. Not a wrong password, and not a broken service.
      if (response.status === 429) throw new StaffError('rate_limited');
      if (!response.ok) throw new StaffError('auth_failed');
      return toSession(await response.json().catch(() => null), now());
    },

    /** Exchanges a refresh token for a new pair. Tokens rotate: the old refresh token stops working. */
    async refresh(refreshToken: string): Promise<SessionTokens> {
      const response = await send('token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: refreshToken } });
      if (response.status === 400 || response.status === 401 || response.status === 403) throw new StaffError('session_ended');
      if (!response.ok) throw new StaffError('auth_failed');
      return toSession(await response.json().catch(() => null), now());
    },

    /** The auth user id that owns this access token, or null when the token is not valid. */
    async userId(accessToken: string): Promise<string | null> {
      const response = await send('user', { method: 'GET', bearer: accessToken });
      if (response.status === 401 || response.status === 403) return null;
      if (!response.ok) throw new StaffError('auth_failed');
      const body = (await response.json().catch(() => null)) as { id?: unknown } | null;
      return typeof body?.id === 'string' ? body.id : null;
    },

    /** Ends the session on the auth service. Best effort: the cookies are cleared either way. */
    async signOut(accessToken: string): Promise<void> {
      try {
        await send('logout', { method: 'POST', bearer: accessToken });
      } catch {
        // nothing to do: the caller clears the cookies
      }
    },
  };
}
