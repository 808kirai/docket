import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { APP_SETTINGS } from '../config/app-settings';
import { ACCESS_COOKIE, accessTokenExpiry, cookieOptions, needsRefresh, REFRESH_COOKIE, withSessionCookies } from './session';

/** A made-up JWT: only the payload matters here, and nothing checks its signature. */
const jwt = (payload: object) => `h.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.s`;

describe('the session cookies', () => {
  it('are httpOnly, same-site, on every path, and secure in production only', () => {
    expect(cookieOptions(true)).toEqual({ httpOnly: true, sameSite: 'lax', secure: true, path: '/', maxAge: APP_SETTINGS.staffSessionHours * 3600 });
    expect(cookieOptions(false).secure).toBe(false);
    expect(cookieOptions(false).httpOnly).toBe(true);
  });

  it('read the expiry from the access token, without checking its signature', () => {
    expect(accessTokenExpiry(jwt({ exp: 1_800_000_000 }))).toBe(1_800_000_000_000);
    expect(accessTokenExpiry('not-a-token')).toBeNull();
    expect(accessTokenExpiry(jwt({ sub: 'x' }))).toBeNull();
  });

  it('say a refresh is due when the token is missing, unreadable, or within a minute of its end', () => {
    const now = 1_800_000_000_000;
    expect(needsRefresh(undefined, now)).toBe(true);
    expect(needsRefresh('bad', now)).toBe(true);
    expect(needsRefresh(jwt({ exp: 1_800_000_000 + 3600 }), now)).toBe(false);
    expect(needsRefresh(jwt({ exp: 1_800_000_000 + 30 }), now)).toBe(true);
  });

  it('property: a refresh is due exactly when less than the margin is left', () => {
    fc.assert(fc.property(fc.integer({ min: -3600, max: 7200 }), (secondsLeft) => {
      const now = 1_800_000_000_000;
      const token = jwt({ exp: now / 1000 + secondsLeft });
      expect(needsRefresh(token, now)).toBe(secondsLeft <= 60);
    }), { numRuns: 300 });
  });

  it('replace the two session cookies in a request header, and keep the others', () => {
    const header = withSessionCookies(`theme=dark; ${ACCESS_COOKIE}=old-a; ${REFRESH_COOKIE}=old-r; lang=sw`, { access: 'new-a', refresh: 'new-r' });
    expect(header.split('; ').sort()).toEqual([`${ACCESS_COOKIE}=new-a`, `${REFRESH_COOKIE}=new-r`, 'lang=sw', 'theme=dark'].sort());
    const cleared = withSessionCookies(`${ACCESS_COOKIE}=old-a; lang=en`, { access: null, refresh: null });
    expect(cleared).toBe('lang=en');
  });
});
