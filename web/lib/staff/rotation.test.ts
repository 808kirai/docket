import { describe, expect, it } from 'vitest';
import { createRotation, REFRESH_GRACE_MS } from './rotation';
import { StaffError } from './errors';
import type { SessionTokens } from './session';

function refresher(options: { delayMs?: number; fail?: boolean } = {}) {
  let calls = 0;
  let clock = 0;
  const refresh = async (token: string): Promise<SessionTokens> => {
    calls++;
    if (options.delayMs) await new Promise((resolve) => setTimeout(resolve, options.delayMs));
    if (options.fail) throw new StaffError('session_ended');
    return { accessToken: `acc-${calls}`, refreshToken: `${token}-next-${calls}`, expiresAt: 0 };
  };
  return { refresh, count: () => calls, setNow: (value: number) => { clock = value; }, now: () => clock };
}

describe('refreshing a session', () => {
  it('two requests that need a refresh at once share one refresh, and neither signs the user out', async () => {
    const r = refresher({ delayMs: 20 });
    const rotation = createRotation({ refresh: r.refresh, now: r.now });
    const [a, b] = await Promise.all([rotation.refreshOnce('ref-1'), rotation.refreshOnce('ref-1')]);
    expect(r.count()).toBe(1);
    expect(a).toEqual(b);
  });

  it('a request that asks again within the grace period gets the same pair, not a second spend', async () => {
    const r = refresher();
    const rotation = createRotation({ refresh: r.refresh, now: r.now });
    const first = await rotation.refreshOnce('ref-1');
    r.setNow(REFRESH_GRACE_MS - 1);
    expect(await rotation.refreshOnce('ref-1')).toEqual(first);
    expect(r.count()).toBe(1);
  });

  it('after the grace period, the same token is spent again', async () => {
    const r = refresher();
    const rotation = createRotation({ refresh: r.refresh, now: r.now });
    await rotation.refreshOnce('ref-1');
    r.setNow(REFRESH_GRACE_MS + 1);
    await rotation.refreshOnce('ref-1');
    expect(r.count()).toBe(2);
  });

  it('a failed refresh is not kept: the next request tries again', async () => {
    let fail = true;
    let calls = 0;
    const rotation = createRotation({
      refresh: async () => {
        calls++;
        if (fail) throw new StaffError('session_ended');
        return { accessToken: 'a', refreshToken: 'r', expiresAt: 0 };
      },
    });
    await expect(rotation.refreshOnce('ref-1')).rejects.toMatchObject({ code: 'session_ended' });
    fail = false;
    await expect(rotation.refreshOnce('ref-1')).resolves.toMatchObject({ accessToken: 'a' });
    expect(calls).toBe(2);
  });

  it('a failure that is not a StaffError becomes auth_failed, with no detail', async () => {
    const rotation = createRotation({ refresh: async () => { throw new Error('secret detail'); } });
    try {
      await rotation.refreshOnce('ref-1');
      throw new Error('should fail');
    } catch (error) {
      expect((error as StaffError).code).toBe('auth_failed');
      expect((error as Error).message).toBe('auth_failed');
    }
  });
});
