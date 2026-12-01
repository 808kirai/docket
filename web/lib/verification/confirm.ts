// The officer's confirmation (G1: AI never decides, and neither does code). A lookup only lists
// candidates. This turns an officer's explicit choice into the rows to store and the R15 screening.
// It does not write to a database: the caller (intake, WP7, or the officer workspace, WP12) does.
import { practisingCertificateCurrent, screenRespondent } from '../rules';
import type { Actor, RespondentType, ScreenResult } from '../rules/types';
import { admissionKey } from './normalize';
import type {
  AdapterId, AdvocateMatch, Lookup, ManualFinding, PractisingStatus, RegisterEntry,
} from './types';
import { VerificationError } from './types';

/** What the case says about the respondent. R15 treats a firm or its employee differently. */
export interface Respondent { type: RespondentType; linkedToFirm: boolean }

/**
 * The officer's explicit choice. There is no "accept the only match" shortcut: they name it.
 * `certificateCurrent` is the officer's own answer on the practising certificate after looking at the
 * official pages: true, false, or null / left out for "not checked". A register's status is
 * shown and stored, never recorded as that answer. R15 decides what "inactive" means without one.
 */
export type Choice =
  | { kind: 'match'; admissionNo: string; certificateCurrent?: boolean | null } // one of the lookup's candidates
  | { kind: 'none_of_these' }  // not any candidate. The person stays unverified: our register missing someone says nothing about the Roll
  | { kind: 'not_on_roll' }    // the officer checked the official Roll and the person is not on it
  | { kind: 'manual'; finding: ManualFinding }; // what the officer read on an official page

/** Values for public.advocates (column names in camelCase). */
export interface AdvocateValues {
  fullName: string;
  /** In the canonical form the database requires (see admissionKey). Null only for a manual finding without one. */
  admissionNo: string | null;
  firm: string | null;
  onRoll: boolean | null;
  /** What the register or page shows. Stored as shown. */
  practisingStatus: PractisingStatus;
  verificationSource: AdapterId;
  verifiedByOfficerId: string;
  verifiedAt: string;
}

/** Values for public.verification_records. The advocate's id is added by the caller once the row exists. */
export interface RecordValues {
  adapter: AdapterId;
  query: { name: string; admissionNo?: string };
  result: {
    outcome: 'match' | 'none_of_these' | 'not_on_roll' | 'manual';
    onRoll: boolean | null;
    /** What the register or page showed, if anything was found. */
    registerStatus: PractisingStatus | null;
    /** The officer's answer. Always null unless the person is on the Roll. */
    certificateCurrent: boolean | null;
    admissionNo: string | null;
    nameDiffers: boolean;
    admissionNoDiffers: boolean;
    candidateCount: number;
  };
  rawSnapshot: Record<string, unknown>;
  officerConfirmed: true;
  confirmedBy: string;
  confirmedAt: string;
}

export interface Confirmation {
  /** Null when no advocate row is called for: nobody was matched, or the officer could not tell. */
  advocate: AdvocateValues | null;
  record: RecordValues;
  /** The R15 screening once this is confirmed: from screenRespondent, never from this file. */
  screening: ScreenResult;
}

const isNamedOfficer = (actor: Actor): actor is Actor & { type: 'officer'; id: string } =>
  actor.type === 'officer' && typeof actor.id === 'string' && actor.id.trim() !== '';

/** The rule's input: the officer's answer and the status shown. Anything not known stays null: R15 asks for review. */
const screen = (respondent: Respondent, onRoll: boolean | null, answer: boolean | null, status: PractisingStatus): ScreenResult =>
  screenRespondent({
    type: respondent.type, onRoll, linkedToFirm: respondent.linkedToFirm,
    practisingCertificateCurrent: onRoll === true ? practisingCertificateCurrent(status, answer) : null,
  });

/** The certificate answer counts only for someone on the Roll. */
const answerFor = (onRoll: boolean | null, answer: boolean | null | undefined): boolean | null =>
  onRoll === true ? (answer ?? null) : null;

/** True while the officer still has to pick: two or more people could be the one meant. */
export const choiceRequired = (lookup: Lookup): boolean =>
  lookup.kind === 'register' && lookup.outcome === 'ambiguous';

const describeEntry = (entry: RegisterEntry) => ({
  admissionNo: entry.admissionNo, fullName: entry.fullName, firm: entry.firm,
  onRoll: entry.onRoll, practisingStatus: entry.practisingStatus,
});
const describe = (match: AdvocateMatch) => ({ ...describeEntry(match.entry), basis: match.basis });

/** What a choice means, before an officer's name and the time are added. */
interface Decision {
  advocate: Omit<AdvocateValues, 'verifiedByOfficerId' | 'verifiedAt'> | null;
  result: RecordValues['result'];
  rawSnapshot: Record<string, unknown>;
  screening: ScreenResult;
}

function decide(lookup: Lookup, choice: Choice, respondent: Respondent): Decision {
  if (lookup.kind === 'manual') {
    if (choice.kind !== 'manual') throw new VerificationError('choice_does_not_fit_lookup');
    return fromFinding(lookup.adapter, choice.finding, respondent);
  }

  // A register lookup: the officer names one candidate, says none of them, or says they checked the Roll.
  if (choice.kind === 'manual') throw new VerificationError('choice_does_not_fit_lookup');
  const candidates = lookup.matches;
  const unmatched = (outcome: 'none_of_these' | 'not_on_roll', onRoll: false | null): Decision => ({
    advocate: null,
    result: {
      outcome, onRoll, registerStatus: null, certificateCurrent: null, admissionNo: null,
      nameDiffers: false, admissionNoDiffers: false, candidateCount: candidates.length,
    },
    rawSnapshot: { checkedAt: lookup.checkedAt, candidates: candidates.map(describe) },
    screening: screen(respondent, onRoll, null, 'unknown'),
  });
  if (choice.kind === 'none_of_these') return unmatched('none_of_these', null);
  if (choice.kind === 'not_on_roll') return unmatched('not_on_roll', false);

  const key = admissionKey(choice.admissionNo);
  const picked = candidates.find((candidate) => admissionKey(candidate.entry.admissionNo) === key);
  if (!picked) throw new VerificationError('choice_not_a_candidate');
  const { entry } = picked;
  const certificateCurrent = answerFor(entry.onRoll, choice.certificateCurrent);
  return {
    advocate: {
      fullName: entry.fullName, admissionNo: admissionKey(entry.admissionNo), firm: entry.firm, onRoll: entry.onRoll,
      practisingStatus: entry.practisingStatus, verificationSource: lookup.adapter,
    },
    result: {
      outcome: 'match', onRoll: entry.onRoll, registerStatus: entry.practisingStatus, certificateCurrent,
      admissionNo: admissionKey(entry.admissionNo), nameDiffers: picked.nameDiffers,
      admissionNoDiffers: picked.admissionNoDiffers, candidateCount: candidates.length,
    },
    rawSnapshot: { checkedAt: lookup.checkedAt, entry: describeEntry(entry) },
    screening: screen(respondent, entry.onRoll, certificateCurrent, entry.practisingStatus),
  };
}

/** An officer's reading of an official page (LSK, Judiciary). */
function fromFinding(adapter: AdapterId, finding: ManualFinding, respondent: Respondent): Decision {
  const admissionNo = finding.admissionNo === undefined || admissionKey(finding.admissionNo) === ''
    ? null : admissionKey(finding.admissionNo);
  // Someone on the Roll is stored once, by number. Without a number two rows could describe one person.
  if (finding.onRoll === true && admissionNo === null) throw new VerificationError('admission_no_required');
  const certificateCurrent = answerFor(finding.onRoll, finding.certificateCurrent);
  return {
    advocate: finding.onRoll === true ? {
      fullName: finding.fullName, admissionNo, firm: finding.firm ?? null, onRoll: true,
      practisingStatus: finding.practisingStatus, verificationSource: adapter,
    } : null,
    result: {
      outcome: 'manual', onRoll: finding.onRoll, registerStatus: finding.onRoll === false ? null : finding.practisingStatus,
      certificateCurrent, admissionNo, nameDiffers: false, admissionNoDiffers: false, candidateCount: 0,
    },
    rawSnapshot: { finding: { ...finding, admissionNo } },
    screening: screen(respondent, finding.onRoll, certificateCurrent, finding.practisingStatus),
  };
}

/**
 * What to show for a choice before the officer confirms it. `current` is the case as it stands:
 * unverified, officer review. `ifConfirmed` is what screenRespondent would say if the officer
 * confirmed exactly `choice`, and null until a choice is given. The redirect appears only under
 * `not_on_roll` (or a register entry that itself says not on the Roll). A suggestion, never a decision.
 */
export function previewScreening(
  lookup: Lookup,
  respondent: Respondent,
  choice?: Choice,
): { current: ScreenResult; ifConfirmed: ScreenResult | null } {
  return {
    current: screen(respondent, null, null, 'unknown'),
    ifConfirmed: choice === undefined ? null : decide(lookup, choice, respondent).screening,
  };
}

interface Input {
  lookup: Lookup;
  choice: Choice | undefined;
  officer: Actor;
  respondent: Respondent;
  now?: () => Date;
}

export function confirmVerification({ lookup, choice, officer, respondent, now = () => new Date() }: Input): Confirmation {
  if (!isNamedOfficer(officer)) throw new VerificationError('officer_required'); // G1
  if (choice === undefined) throw new VerificationError('choice_required');
  const at = now().toISOString();
  const query = { name: lookup.query.name, ...(lookup.query.admissionNo === undefined ? {} : { admissionNo: lookup.query.admissionNo }) };
  const decision = decide(lookup, choice, respondent);
  return {
    advocate: decision.advocate && { ...decision.advocate, verifiedByOfficerId: officer.id, verifiedAt: at },
    record: {
      adapter: lookup.adapter, query, result: decision.result, rawSnapshot: decision.rawSnapshot,
      officerConfirmed: true, confirmedBy: officer.id, confirmedAt: at,
    },
    screening: decision.screening,
  };
}
