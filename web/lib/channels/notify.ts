// One SMS, end to end: the text is rendered from a fixed template, sent through the sandbox, and an
// audit row is written with the result. A failed send is recorded as failed, with no sent_at.
import { type Lang } from '../i18n';
import { renderSms, smsLanguage, type SmsCode, type SmsVars } from './templates';
import { type SmsResult } from './sms';

export interface NotificationRow {
  case_id: string;
  recipient_id: string | null;
  channel: 'sms';
  template: string;
  status: 'sent' | 'failed';
  sent_at: string | null;
}

export interface NotifyDeps {
  send(to: string, message: string): Promise<SmsResult>;
  record(row: NotificationRow): Promise<void>;
  now(): Date;
}

export interface SmsRequest {
  caseId: string;
  recipientId: string | null;
  language: Lang;
  /** International format. Never logged. */
  to: string;
  code: SmsCode;
  /** The value stored in notifications.template, e.g. reminder_50 or status_awaiting_advocate. */
  template: string;
  vars: SmsVars;
}

export async function sendTemplatedSms(request: SmsRequest, deps: NotifyDeps): Promise<SmsResult> {
  const message = renderSms(smsLanguage(request.code, request.language), request.code, request.vars);
  const result = await deps.send(request.to, message);
  await deps.record({
    case_id: request.caseId,
    recipient_id: request.recipientId,
    channel: 'sms',
    template: request.template,
    status: result.status,
    sent_at: result.status === 'sent' ? deps.now().toISOString() : null,
  });
  return result;
}
