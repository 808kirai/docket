// The timer job's database from the environment: a missing URL or service key refuses at once, with a code; both
// present gives a database. The environment is passed in, never read from process.env here.
import { describe, expect, it } from 'vitest';
import { serviceTimerDb } from './service-db';
import { TimerError } from './types';

const URL = 'https://db.example.test';
const KEY = 'service-key-do-not-leak-0123456789';

function codeOf(work: () => unknown): string | null {
  try {
    work();
    return null;
  } catch (error) {
    return error instanceof TimerError ? error.code : 'other';
  }
}

describe('serviceTimerDb', () => {
  it('no URL is refused with not_configured', () => {
    expect(codeOf(() => serviceTimerDb({ SUPABASE_SERVICE_ROLE_KEY: KEY }))).toBe('not_configured');
  });

  it('no service key is refused with not_configured', () => {
    expect(codeOf(() => serviceTimerDb({ NEXT_PUBLIC_SUPABASE_URL: URL }))).toBe('not_configured');
  });

  it('an empty URL or key counts as missing', () => {
    expect(codeOf(() => serviceTimerDb({ NEXT_PUBLIC_SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: KEY }))).toBe('not_configured');
    expect(codeOf(() => serviceTimerDb({ NEXT_PUBLIC_SUPABASE_URL: URL, SUPABASE_SERVICE_ROLE_KEY: '' }))).toBe('not_configured');
  });

  it('with both present, a database is returned and nothing is thrown', () => {
    expect(codeOf(() => serviceTimerDb({ NEXT_PUBLIC_SUPABASE_URL: URL, SUPABASE_SERVICE_ROLE_KEY: KEY }))).toBeNull();
    expect(serviceTimerDb({ NEXT_PUBLIC_SUPABASE_URL: URL, SUPABASE_SERVICE_ROLE_KEY: KEY })).toBeDefined();
  });
});
