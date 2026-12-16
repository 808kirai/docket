// The public tracker: a file reference and a tracking PIN give the case's status and the next step, and
// nothing else (no names, amounts or documents). Every path does the same work: the limiter is asked, the
// PIN is checked in the database, and a case is read only when the PIN matched. A miss and a lockout give
// the same answer, and a bad reference or PIN is still checked against the database (a fixed dummy), so the
// time taken does not say which part failed. Nothing here logs a reference or a PIN.
import { createHash } from 'node:crypto';
import type { Lang } from '../i18n';
import type { AttemptLimiter } from '../channels/attempts';
import { isCaseStatus, type CaseStatus } from '../channels/status';

const REF = /^ACC\/\d{4}\/\d{6}$/;
const PIN = /^\d{6}$/;
const DUMMY_REF = 'ACC/0000/000000';
const DUMMY_PIN = '000000';

/** The reference as typed, cleaned: spaces trimmed, letters upper case. Null when it is not a reference. */
export function normaliseRef(raw: string): string | null {
  const ref = raw.trim().toUpperCase();
  return REF.test(ref) ? ref : null;
}

export function normalisePin(raw: string): string | null {
  const pin = raw.trim();
  return PIN.test(pin) ? pin : null;
}

/** The limiter key for a case: a hash of the normalised reference, so PIN guessing on one case is capped whatever the IP. */
export function trackingKey(ref: string): string {
  return `track:${createHash('sha256').update(ref, 'utf8').digest('hex')}`;
}

/** The next step for each status. Two texts only; the wording is for the complainant to read, not a legal claim. */
export function nextStepKey(status: CaseStatus): 'track.next.closed' | 'track.next.wait' {
  return status === 'closed_recovered' || status === 'rejected_no_substance' || status === 'redirected_out_of_scope'
    ? 'track.next.closed'
    : 'track.next.wait';
}

/** What the limiters count for a typed reference: the normalised reference, or a fixed form of a value that is not one. */
export function refLimitValue(rawRef: string): string {
  return normaliseRef(rawRef) ?? `invalid:${rawRef.trim().toUpperCase().slice(0, 64)}`;
}

export interface TrackDeps {
  /** The case id for a reference and PIN, or null (check_tracking_pin). */
  checkPin(ref: string, pin: string): Promise<string | null>;
  /** The status and language of a case, or null. */
  getCase(caseId: string): Promise<{ status: CaseStatus; language: Lang } | null>;
  limiter: AttemptLimiter;
}

export type TrackResult =
  | { state: 'found'; language: Lang; statusKey: string; nextKey: string }
  | { state: 'refused' }
  | { state: 'unavailable' };

export async function trackCase(rawRef: string, rawPin: string, deps: TrackDeps): Promise<TrackResult> {
  const ref = normaliseRef(rawRef);
  const pin = normalisePin(rawPin);
  const keys = [trackingKey(refLimitValue(rawRef))];
  const locked = deps.limiter.isLocked(keys);
  deps.limiter.recordFailure(keys); // reserve this try before the database is asked (as USSD does)

  let caseId: string | null;
  let c: { status: CaseStatus; language: Lang } | null;
  try {
    caseId = await deps.checkPin(ref ?? DUMMY_REF, pin ?? DUMMY_PIN);
    c = caseId ? await deps.getCase(caseId) : null;
  } catch {
    return { state: 'unavailable' };
  }
  if (locked || !ref || !pin || !c || !isCaseStatus(c.status)) return { state: 'refused' };
  deps.limiter.undo(keys);
  return { state: 'found', language: c.language, statusKey: `channel.status.${c.status}`, nextKey: nextStepKey(c.status) };
}
