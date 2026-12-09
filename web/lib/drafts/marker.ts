// The first line of a stored draft says it is a draft. The body is stored when the draft is made, so that line goes
// out of date. The officer's view shows the status line for the draft's state, and the stored body is never changed.
import { TRANSITIONS } from '../rules/constants';
import { t, type Lang, type MessageKey } from '../i18n';
import { ORDER_KINDS, type DraftKind } from './templates';

/** Every case status the map reaches from `from`, not counting `from` itself unless the map loops back to it. */
export function reachableFrom(from: string): Set<string> {
  const seen = new Set<string>();
  const queue: string[] = [...(TRANSITIONS[from as keyof typeof TRANSITIONS] ?? [])];
  while (queue.length > 0) {
    const next = queue.shift()!;
    if (seen.has(next)) continue;
    seen.add(next);
    queue.push(...(TRANSITIONS[next as keyof typeof TRANSITIONS] ?? []));
  }
  return seen;
}

/**
 * The case statuses from which the order has been issued: order_issued, and each status the map reaches after it from
 * which the case cannot come back to order_drafted (a reopened case can go back to drafting, so it is not counted).
 */
export function issuedStatuses(): Set<string> {
  const issued = new Set<string>(['order_issued']);
  for (const status of reachableFrom('order_issued')) {
    if (!reachableFrom(status).has('order_drafted')) issued.add(status);
  }
  return issued;
}

const DRAFT_LINE = 'draft.marker' as MessageKey;

/**
 * The first line for a draft as the officer should read it. A draft (not yet approved) keeps its draft line. An approved
 * order says it is approved and not yet issued, or issued once the case has moved past the order. An approved draft that
 * is not an order (a call for an answer, say) says only that it is approved.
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
  if (!(ORDER_KINDS as readonly string[]).includes(kind as DraftKind)) return 'draft.marker.approved_only' as MessageKey;
  return issuedStatuses().has(caseStatus) ? ('draft.marker.issued' as MessageKey) : ('draft.marker.approved' as MessageKey);
}
