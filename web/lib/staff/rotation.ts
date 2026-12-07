// Refresh tokens rotate: the first refresh gives a new refresh token, and the old one stops working.
// Two requests that both find the access token expired must not both spend the same refresh token,
// or the second is refused and the user is signed out by mistake. So a refresh is shared: a second
// request that asks with the same refresh token within the grace period gets the first one's answer.
// A failed refresh is not kept, so the next request may try again.
import { StaffError } from './errors';
import type { SessionTokens } from './session';

export const REFRESH_GRACE_MS = 10_000;

export interface RotationOptions {
  refresh: (refreshToken: string) => Promise<SessionTokens>;
  now?: () => number;
  graceMs?: number;
}

export function createRotation({ refresh, now = () => Date.now(), graceMs = REFRESH_GRACE_MS }: RotationOptions) {
  const inFlight = new Map<string, { at: number; result: Promise<SessionTokens> }>();

  function forget(refreshToken: string, entry: { result: Promise<SessionTokens> }) {
    if (inFlight.get(refreshToken)?.result === entry.result) inFlight.delete(refreshToken);
  }

  return {
    /** New tokens for the session, or StaffError('session_ended') when the refresh token is no good. */
    async refreshOnce(refreshToken: string): Promise<SessionTokens> {
      const at = now();
      for (const [key, entry] of inFlight) if (at - entry.at > graceMs) inFlight.delete(key);
      const existing = inFlight.get(refreshToken);
      if (existing) return existing.result;

      const result = refresh(refreshToken);
      const entry = { at, result };
      inFlight.set(refreshToken, entry);
      try {
        return await result;
      } catch (error) {
        forget(refreshToken, entry);
        if (error instanceof StaffError) throw error;
        throw new StaffError('auth_failed');
      }
    },
  };
}
