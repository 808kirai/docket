// The first line of a stored draft says it is a draft. The body is stored when the draft is made, so that line goes
// out of date. The officer's view shows the status line for the draft's state, and the stored body is never changed.
import { t, type Lang, type MessageKey } from '../i18n';
import { ORDER_KINDS, type DraftKind } from './templates';

const DRAFT_LINE = 'draft.marker' as MessageKey;

/**
 * The first line for a draft as the officer should read it. A draft that is not approved keeps its draft line.
 * An approved order says "approved, not yet issued" while its case is at order_drafted, and "issued" while its case is
 * at order_issued. In any other case status, and for any approved draft that is not an order, it says only "approved".
 * The case status is the one the page already shows.
 */
export function bodyForStatus(body: string, status: string, lang: Lang, kind: string, caseStatus: string): string {
  const stateKey = stateLineKey(status, kind, caseStatus);
  if (!stateKey) return body;
  for (const draftLang of ['en', 'sw'] as const) {
    const draftLine = t(draftLang, DRAFT_LINE);
    if (body.startsWith(draftLine)) return t(lang, stateKey) + body.slice(draftLine.length);
  }
  return body;
}

function stateLineKey(status: string, kind: string, caseStatus: string): MessageKey | null {
  if (status === 'issued') return 'draft.marker.issued' as MessageKey;
  if (status !== 'approved') return null;
  if ((ORDER_KINDS as readonly string[]).includes(kind as DraftKind)) {
    if (caseStatus === 'order_drafted') return 'draft.marker.approved' as MessageKey;
    if (caseStatus === 'order_issued') return 'draft.marker.issued' as MessageKey;
  }
  return 'draft.marker.approved_only' as MessageKey;
}
