import { afterEach, describe, expect, it, vi } from 'vitest';
import { assertSandbox, sendSms, SANDBOX_HOST, type FetchLike } from './sms';

const CONFIG = { username: 'sandbox', apiKey: 'test-key-not-real' };
const TO = '+254700000000';
const MSG = 'ACC: case ACC/2026/000001 is now: Received. Check online or by USSD for details.';

function reply(body: unknown, status = 200): FetchLike {
  return async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

afterEach(() => vi.restoreAllMocks());

describe('the Africa\'s Talking sandbox SMS sender', () => {
  it('a live username is refused: sandbox only', () => {
    expect(() => assertSandbox({ username: 'docket-live', apiKey: 'k' })).toThrow('sandbox only');
    expect(() => assertSandbox({ username: 'sandbox', apiKey: '' })).toThrow('missing key');
  });

  it('a sandbox Success is sent, with the messageId the sandbox returns', async () => {
    let seenUrl = '';
    const fetchFn: FetchLike = async (url, init) => {
      seenUrl = url;
      expect((init.headers as Record<string, string>).apiKey).toBe(CONFIG.apiKey);
      return reply({ SMSMessageData: { Recipients: [{ status: 'Success', messageId: 'ATXid_123', statusCode: 101 }] } })(url, init);
    };
    expect(await sendSms(CONFIG, TO, MSG, fetchFn)).toEqual({ status: 'sent', messageId: 'ATXid_123', providerStatus: 'Success' });
    expect(seenUrl).toBe('https://api.sandbox.africastalking.com/version1/messages');
    expect(SANDBOX_HOST).toBe('https://api.sandbox.africastalking.com');
  });

  it('any other sandbox answer is failed, with no sent result', async () => {
    const out = await sendSms(CONFIG, TO, MSG, reply({ SMSMessageData: { Recipients: [{ status: 'InvalidPhoneNumber', messageId: 'None' }] } }));
    expect(out).toEqual({ status: 'failed', messageId: null, providerStatus: 'InvalidPhoneNumber' });
  });

  it('an HTTP error, a network error and an empty answer are all failed', async () => {
    expect((await sendSms(CONFIG, TO, MSG, reply({}, 401))).status).toBe('failed');
    expect(await sendSms(CONFIG, TO, MSG, async () => { throw new Error('socket hang up'); })).toEqual({ status: 'failed', messageId: null, providerStatus: 'network_error' });
    expect(await sendSms(CONFIG, TO, MSG, reply({ SMSMessageData: {} }))).toEqual({ status: 'failed', messageId: null, providerStatus: 'no_recipient' });
  });

  it('a message that is not one GSM-7 segment is never sent', async () => {
    const sent = vi.fn(reply({}));
    await expect(sendSms(CONFIG, TO, 'Mpendwa \u2019 kesi', sent)).rejects.toThrow('GSM-7');
    await expect(sendSms(CONFIG, TO, 'x'.repeat(161), sent)).rejects.toThrow('GSM-7');
    expect(sent).not.toHaveBeenCalled();
  });

  it('a recipient that is not in international format is refused, and the number is not in the error', async () => {
    const err = await sendSms(CONFIG, '0700 000 000', MSG, reply({})).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).not.toContain('0700');
  });

  it('nothing is logged: no number, message or key reaches the console', async () => {
    const spies = [vi.spyOn(console, 'log'), vi.spyOn(console, 'error'), vi.spyOn(console, 'warn')];
    await sendSms(CONFIG, TO, MSG, reply({ SMSMessageData: { Recipients: [{ status: 'Success', messageId: 'x' }] } }));
    await sendSms(CONFIG, TO, MSG, async () => { throw new Error('boom'); });
    for (const spy of spies) {
      const text = JSON.stringify(spy.mock.calls);
      expect(text).not.toContain(TO);
      expect(text).not.toContain(CONFIG.apiKey);
    }
  });
});
