import { describe, expect, it } from 'vitest';
import { sendTemplatedSms, type NotificationRow, type NotifyDeps } from './notify';

const NOW = new Date('2026-12-02T10:00:00Z');
const REQUEST = {
  caseId: '11111111-2222-3333-4444-555555555555',
  recipientId: null,
  language: 'sw' as const,
  to: '+254700000000',
  code: 'status' as const,
  template: 'status_awaiting_advocate',
  vars: { ref: 'ACC/2026/000001', status: 'awaiting_advocate' as const },
};

function deps(result: 'sent' | 'failed'): NotifyDeps & { rows: NotificationRow[]; messages: string[] } {
  const rows: NotificationRow[] = [];
  const messages: string[] = [];
  return {
    rows, messages,
    now: () => NOW,
    send: async (_to, message) => {
      messages.push(message);
      return result === 'sent'
        ? { status: 'sent', messageId: 'id-1', providerStatus: 'Success' }
        : { status: 'failed', messageId: null, providerStatus: 'InvalidPhoneNumber' };
    },
    record: async (row) => { rows.push(row); },
  };
}

describe('a templated SMS, sent and recorded', () => {
  it('a sent message is recorded as sent, with the time it went', async () => {
    const d = deps('sent');
    await sendTemplatedSms(REQUEST, d);
    expect(d.rows).toEqual([{
      case_id: REQUEST.caseId, recipient_id: null, channel: 'sms', template: 'status_awaiting_advocate',
      status: 'sent', sent_at: '2026-12-02T10:00:00.000Z',
    }]);
    expect(d.messages[0]).toContain('Inasubiri jibu la wakili');
  });

  it('a failed send is recorded as failed, with no sent_at, never as sent', async () => {
    const d = deps('failed');
    const result = await sendTemplatedSms(REQUEST, d);
    expect(result.status).toBe('failed');
    expect(d.rows[0]).toMatchObject({ status: 'failed', sent_at: null });
  });

  it('the audit row never holds the phone number or the message text', async () => {
    const d = deps('sent');
    await sendTemplatedSms(REQUEST, d);
    expect(JSON.stringify(d.rows)).not.toContain('+254700000000');
    expect(JSON.stringify(d.rows)).not.toContain('ACC/2026/000001');
  });
});
