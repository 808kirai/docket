// The new environment name, the route, and the words. (web/lib/config/env-example.test.ts is not touched:
// it only checks that its own list of names is present.)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import en from '../i18n/en.json';
import sw from '../i18n/sw.json';
import { POST } from '../../app/api/cron/timers/route';

describe('.env.example', () => {
  const text = readFileSync(fileURLToPath(new URL('../../../.env.example', import.meta.url)), 'utf8');
  const line = text.split(/\r?\n/).find((l) => l.startsWith('CRON_SECRET='));

  it('lists CRON_SECRET once, with no value', () => {
    expect(line).toBeDefined();
    expect(text.split(/\r?\n/).filter((l) => l.startsWith('CRON_SECRET='))).toHaveLength(1);
    expect(line!.slice('CRON_SECRET='.length).replace(/\s+#.*$/, '').trim()).toBe('');
  });
});

describe('POST /api/cron/timers', () => {
  const request = (authorization?: string) =>
    new Request('https://app.example.test/api/cron/timers', { method: 'POST', ...(authorization ? { headers: { authorization } } : {}) });

  it('stays shut without a secret, and refuses a wrong one, before it touches the database', async () => {
    vi.stubEnv('CRON_SECRET', '');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
    expect((await POST(request('Bearer x'))).status).toBe(500);
    vi.stubEnv('CRON_SECRET', 'right-secret');
    expect((await POST(request('Bearer wrong'))).status).toBe(401);
    expect((await POST(request())).status).toBe(401);
    // the right secret, but no database configured: a code, not a crash
    const response = await POST(request('Bearer right-secret'));
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ ok: false, error: 'not_configured' });
    vi.unstubAllEnvs();
  });
});

describe('timer strings', () => {
  const keys = (messages: Record<string, string>) => Object.keys(messages).filter((k) => k.startsWith('timers.'));

  it('exist in both languages', () => {
    expect(keys(sw).sort()).toEqual(keys(en).sort());
    expect(keys(en).length).toBeGreaterThan(0);
  });

  it('quote the rules: R03 "investigate under s.53(4)(d)", R09 "the Commission may assess the fee"', () => {
    expect(en['timers.suggest.investigate'].toLowerCase()).toContain('investigate under s.53(4)(d)');
    expect(en['timers.suggest.assessFee']).toContain('may assess the fee');
    expect(en['timers.suggest.assessFee']).toContain('s.53(6D)');
    expect(sw['timers.suggest.investigate']).toContain('s.53(4)(d)');
    expect(sw['timers.suggest.assessFee']).toContain('s.53(6D)');
  });

  it('never cite a section for a product timing: reminders and the demo clock are app settings (G2)', () => {
    for (const messages of [en, sw] as Record<string, string>[]) {
      for (const key of keys(messages)) {
        if (key.startsWith('timers.suggest.')) continue;
        expect(messages[key], key).not.toMatch(/\bs\.\s?\d|section|kifungu/i);
      }
    }
  });

  it('have words for every demo-clock refusal', () => {
    for (const code of ['demo_mode_off', 'demo_clock_disabled', 'demo_clock_days', 'actor_not_allowed']) {
      expect(en).toHaveProperty([`timers.demoClock.error.${code}`]);
      expect(sw).toHaveProperty([`timers.demoClock.error.${code}`]);
    }
  });
});
