// The SMS delivery-report callback: a secret path segment. Reports are acknowledged, not stored.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { POST } from './route';

const SECRET = 'x'.repeat(40);

function report(token: string): [Request, { params: Promise<{ token: string }> }] {
  return [
    new Request(`https://app.example.test/api/sms/${token}`, { method: 'POST', body: new URLSearchParams({ id: 'ATXid_1', status: 'Success' }) }),
    { params: Promise.resolve({ token }) },
  ];
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('POST /api/sms/[token]', () => {
  it('is shut when no secret is configured', async () => {
    vi.stubEnv('AT_CALLBACK_SECRET', '');
    expect((await POST(...report(SECRET))).status).toBe(404);
  });

  it('refuses a wrong token with 404', async () => {
    vi.stubEnv('AT_CALLBACK_SECRET', SECRET);
    expect((await POST(...report('y'.repeat(40)))).status).toBe(404);
  });

  it('acknowledges a report with the right token', async () => {
    vi.stubEnv('AT_CALLBACK_SECRET', SECRET);
    const response = await POST(...report(SECRET));
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('ok');
  });
});
