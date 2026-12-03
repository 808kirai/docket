// Sends one SMS through the Africa's Talking SANDBOX. The sandbox host is fixed here and the sender
// refuses any username other than "sandbox", so a live account cannot be used by accident (plan: sandbox
// only, live short codes cost money). Nothing here logs the number, the message or the key.
// What the sandbox returns is what we store: "Success" means sent, anything else means failed.
import { gsm7Length, isGsm7, SINGLE_SEGMENT } from './gsm7';

export const SANDBOX_HOST = 'https://api.sandbox.africastalking.com';

export interface SmsConfig {
  username: string;
  apiKey: string;
}

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface SmsResult {
  status: 'sent' | 'failed';
  messageId: string | null;
  /** The sandbox's recipient status, e.g. "Success", or a short code of our own when no answer came. */
  providerStatus: string;
}

export function assertSandbox(config: SmsConfig): void {
  if (config.username !== 'sandbox') throw new Error('sms: sandbox only');
  if (!config.apiKey) throw new Error('sms: missing key');
}

export async function sendSms(
  config: SmsConfig,
  to: string,
  message: string,
  fetchFn: FetchLike = (url, init) => fetch(url, init),
): Promise<SmsResult> {
  assertSandbox(config);
  if (!/^\+\d{9,15}$/.test(to)) throw new Error('sms: recipient must be in international format');
  if (!isGsm7(message) || gsm7Length(message) > SINGLE_SEGMENT) throw new Error('sms: message is not one GSM-7 segment');

  const body = new URLSearchParams({ username: config.username, to, message });
  let response: Response;
  try {
    response = await fetchFn(`${SANDBOX_HOST}/version1/messages`, {
      method: 'POST',
      headers: { apiKey: config.apiKey, Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
  } catch {
    return { status: 'failed', messageId: null, providerStatus: 'network_error' };
  }
  if (!response.ok) return { status: 'failed', messageId: null, providerStatus: `http_${response.status}` };

  const json = (await response.json().catch(() => null)) as
    | { SMSMessageData?: { Recipients?: { status?: string; messageId?: string | number }[] } }
    | null;
  const recipient = json?.SMSMessageData?.Recipients?.[0];
  if (recipient?.status === 'Success') {
    return { status: 'sent', messageId: recipient.messageId === undefined ? null : String(recipient.messageId), providerStatus: 'Success' };
  }
  return { status: 'failed', messageId: null, providerStatus: recipient?.status ?? 'no_recipient' };
}
