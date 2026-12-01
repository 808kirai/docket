// Advocate verification (M3, R15). Adapters return matches; only a named officer confirms one (G1).
// These names mirror the database enums verification_adapter and practising_status.

export type AdapterId = 'mock' | 'lsk_manual' | 'judiciary_manual';
export type PractisingStatus = 'active' | 'inactive' | 'unknown';

/** One person in a register. */
export interface RegisterEntry {
  admissionNo: string;
  fullName: string;
  firm: string | null;
  onRoll: boolean;
  practisingStatus: PractisingStatus;
}

/** What the officer types in. The admission number is optional. */
export interface AdvocateQuery {
  name: string;
  admissionNo?: string;
}

export interface AdvocateMatch {
  entry: RegisterEntry;
  /** 'admission_no': found by its number. 'name': found by its name. */
  basis: 'admission_no' | 'name';
  /** Found by number, but the typed name does not fit the entry. The officer sees this. */
  nameDiffers: boolean;
  /** A number was typed, but it belongs to someone else or to nobody in this register. */
  admissionNoDiffers: boolean;
}

/** none: nobody found. single: one person found. ambiguous: two or more could be the person. */
export type LookupOutcome = 'none' | 'single' | 'ambiguous';

/** From a register we can search. */
export interface RegisterLookup {
  kind: 'register';
  adapter: 'mock';
  query: AdvocateQuery;
  matches: AdvocateMatch[];
  outcome: LookupOutcome;
  checkedAt: string; // ISO UTC
}

export interface ManualLink {
  /** i18n key of the label. */
  labelKey: `verification.link.${string}`;
  url: string;
}

/** The official LSK and Judiciary pages cannot be searched by us: the officer opens them and reports back. */
export interface ManualCheck {
  kind: 'manual';
  adapter: 'lsk_manual' | 'judiciary_manual';
  query: AdvocateQuery;
  links: ManualLink[];
  checkedAt: string;
}

export type Lookup = RegisterLookup | ManualCheck;

export interface VerificationAdapter<L extends Lookup = Lookup> {
  readonly id: AdapterId;
  lookup(query: AdvocateQuery): Promise<L>;
}

/** What an officer found by hand on an official page. */
export interface ManualFinding {
  fullName: string;
  admissionNo?: string;
  firm?: string | null;
  onRoll: boolean | null; // null: could not tell
  /** The status the page shows. It is shown and stored; it is not read as a legal fact. */
  practisingStatus: PractisingStatus;
  /** The officer's own answer on the practising certificate: true, false, or null / left out = not checked. */
  certificateCurrent?: boolean | null;
}

export type VerificationErrorCode =
  | 'officer_required' | 'choice_required' | 'choice_not_a_candidate'
  | 'choice_does_not_fit_lookup' | 'query_name_required' | 'admission_no_required';

/** A refusal with a code to translate. The message never carries a name or number. */
export class VerificationError extends Error {
  constructor(readonly code: VerificationErrorCode) {
    super(code);
    this.name = 'VerificationError';
  }
}
