// The first line of a stored draft says it is a draft. Once the draft is approved or issued, that line is out of date,
// so the officer's view shows the status line for its state. The stored body is not changed (it is what was approved).
import { t, type Lang, type MessageKey } from '../i18n';

const STATE_LINE: Partial<Record<string, MessageKey>> = {
  approved: 'draft.marker.approved' as MessageKey,
  issued: 'draft.marker.issued' as MessageKey,
};

/** The body as the officer should read it for this status: the draft line is replaced once approved or issued. */
export function bodyForStatus(body: string, status: string, lang: Lang): string {
  const stateKey = STATE_LINE[status];
  if (!stateKey) return body;
  for (const draftLang of ['en', 'sw'] as const) {
    const draftLine = t(draftLang, 'draft.marker' as MessageKey);
    if (body.startsWith(draftLine)) return t(lang, stateKey) + body.slice(draftLine.length);
  }
  return body;
}
