// Africa's Talking USSD callback. The path segment must equal AT_CALLBACK_SECRET (constant-time check).
// The reply is plain text starting with CON or END. Nothing from the request is logged.
import { callbackAuthorised } from '../../../../lib/channels/callback-auth';
import { ussdDeps } from '../../../../lib/channels/db';
import { ussdReply } from '../../../../lib/channels/ussd';

export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!callbackAuthorised(token, process.env.AT_CALLBACK_SECRET)) {
    return new Response('', { status: 404 });
  }
  const form = await request.formData();
  const text = String(form.get('text') ?? '');
  const phone = String(form.get('phoneNumber') ?? '');
  const reply = await ussdReply(text, phone, ussdDeps());
  return new Response(reply, { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
