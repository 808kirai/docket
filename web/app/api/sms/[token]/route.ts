// Africa's Talking SMS delivery-report callback. The path segment must equal AT_CALLBACK_SECRET.
// GAP: delivery reports are acknowledged but not yet written back; the sent or failed result is stored when
// the message is sent (notify.ts). Nothing from the request is logged.
import { callbackAuthorised } from '../../../../lib/channels/callback-auth';

export async function POST(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!callbackAuthorised(token, process.env.AT_CALLBACK_SECRET)) {
    return new Response('', { status: 404 });
  }
  return new Response('ok', { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
