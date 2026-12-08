// The text of each draft. Every string is in en.json and sw.json (draft.*). The legal sentences are the
// ones in docs/legal-rules.md (R07 order text, R08 review, R12 appeal, R22 footer). The referral cover note
// and the complainant summary are placeholders or plain facts, with no legal claim (see the PR).
import { t, type Lang, type MessageKey } from '../i18n';
import { formatKes } from './money';
import { FEE_NOTE_DAYS } from '../rules/constants';

export const DRAFT_KINDS = ['call_for_answer', 'fee_note_order', 'surrender_order', 'compensation_rec', 'referral', 'summary'] as const;
export type DraftKind = (typeof DRAFT_KINDS)[number];
export const ORDER_KINDS: readonly DraftKind[] = ['fee_note_order', 'surrender_order', 'compensation_rec'];

export interface DraftFacts {
  reference: string;
  ruleVersion: string;
  statuteVersion: string;
  amountCents?: number;
  lossCovers?: string;
  deadline?: string;
  status?: string;
  admittedCents?: number;
  disputedCents?: number;
  nextStep?: string;
}

const key = (name: string) => name as MessageKey;

function fill(text: string, values: Record<string, string>): string {
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => values[name] ?? whole);
}

/** The body of a draft, with the DRAFT marker in its first line. The footer on every order (R22). */
export function renderDraft(kind: DraftKind, lang: Lang, facts: DraftFacts): string {
  const values: Record<string, string> = {
    ref: facts.reference,
    amount: facts.amountCents === undefined ? '' : formatKes(facts.amountCents),
    loss: facts.lossCovers ?? '',
    deadline: facts.deadline ?? '',
    status: facts.status ?? '',
    admitted: facts.admittedCents === undefined ? '' : formatKes(facts.admittedCents),
    disputed: facts.disputedCents === undefined ? '' : formatKes(facts.disputedCents),
    next: facts.nextStep ?? '',
    rules: facts.ruleVersion,
    statute: facts.statuteVersion,
    days: String(FEE_NOTE_DAYS), // the fee note period (s.53(6D)), from the rules, never typed here
  };
  const lines = [t(lang, key('draft.marker')), t(lang, key(`draft.${kind}.body`))];
  if (ORDER_KINDS.includes(kind)) {
    lines.push(t(lang, key(`draft.${kind}.extra`)));
    lines.push(t(lang, key('draft.review')), t(lang, key('draft.appeal')), t(lang, key('draft.footer')));
  }
  return fill(lines.filter((line) => line.length > 0).join('\n\n'), values);
}
