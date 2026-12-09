'use server';
// The answer form's submit, shared by the English and Kiswahili pages. It runs on the server: the
// service key and the link secret never reach the browser. The result is a redirect that carries
// only a code, never the database's text.
import { redirect } from 'next/navigation';
import { answerFromForm, lineIdsFromField } from '../../../lib/advocate-link/form';
import { LinkError } from '../../../lib/advocate-link/errors';
import { linkServices } from '../../../lib/advocate-link/server';
import { submitAnswer } from '../../../lib/advocate-link/link';

function field(formData: FormData, name: string): string | null {
  const value = formData.get(name);
  return typeof value === 'string' ? value : null;
}

export async function submitReply(formData: FormData): Promise<void> {
  const token = field(formData, 'token') ?? '';
  const lang = field(formData, 'lang') === 'sw' ? 'sw' : 'en';
  const base = `${lang === 'sw' ? '/sw/respond/' : '/respond/'}${encodeURIComponent(token)}`;
  let outcome = 'done';
  try {
    const { rest, config } = linkServices();
    const answer = answerFromForm((name) => field(formData, name), lineIdsFromField(field(formData, 'line_ids')));
    await submitAnswer(rest, config, { token, submissionId: field(formData, 'submission_id') ?? '', answer });
  } catch (error) {
    outcome = error instanceof LinkError ? error.code : 'db_failed';
  }
  redirect(outcome === 'done' ? `${base}?done=1` : `${base}?error=${outcome}`);
}
