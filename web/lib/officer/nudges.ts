// What the case view says beside the figures, each from its rule in docs/legal-rules.md. Every one is
// information or a suggestion. None decides anything, and none is a finding of wrongdoing (R16, R20, G1).
import { clientAccountHint } from '../rules/index';

const NAIROBI_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** R09: "Served N days after the order", for information only. Days are counted on Nairobi calendar dates. */
export function servedAfterDays(orderDate: string, servedAt: string | null): number | null {
  if (!servedAt) return null;
  const served = new Date(Date.parse(servedAt) + NAIROBI_OFFSET_MS).toISOString().slice(0, 10);
  const days = Math.round((Date.parse(served) - Date.parse(orderDate)) / DAY_MS);
  return days >= 0 ? days : null;
}

/** R10: a 6E inquiry is suggested when lines are disputed with no evidence, or when R16 fires. */
export function accountsInquirySuggested(input: { disputedWithoutEvidence: number; receivingAccountName: string | null }): boolean {
  const worthChecking = input.receivingAccountName !== null && clientAccountHint(input.receivingAccountName);
  return input.disputedWithoutEvidence > 0 || worthChecking;
}

/** R16: the account hint, as the words "worth checking" (never a finding). */
export function clientAccountWorthChecking(accountName: string): boolean {
  return clientAccountHint(accountName);
}

/** R11: for an unpaid order, the enforcement options as suggestions, with the route marked as to be confirmed. */
export function enforcementOptions(unpaidOrder: boolean): string[] {
  return unpaidOrder ? ['warrant_s53_7_if_applicable', 'referral_s77_or_s60'] : [];
}

/** R20: both options are shown, in no order and with no automatic routing. */
export const DISPUTED_ROUTING_OPTIONS = ['acc', 'dci'] as const;

/** R05: the surrendered total shown next to a compensation draft's "Loss this award covers", so double counting is easy to see. */
export function surrenderedBesideCompensation(surrenderedCents: number): number {
  if (!Number.isSafeInteger(surrenderedCents) || surrenderedCents < 0) throw new RangeError('surrendered amount must be a whole number of cents');
  return surrenderedCents;
}
