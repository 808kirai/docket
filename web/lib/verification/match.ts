// Looks a person up in a register. It returns candidates; it never decides who the person is.
import { admissionKey, nameFits, nameTokens } from './normalize';
import type { AdvocateMatch, AdvocateQuery, LookupOutcome, RegisterEntry } from './types';
import { VerificationError } from './types';

export interface SearchResult { matches: AdvocateMatch[]; outcome: LookupOutcome }

const byNameThenNumber = (a: AdvocateMatch, b: AdvocateMatch): number =>
  a.entry.fullName < b.entry.fullName ? -1 : a.entry.fullName > b.entry.fullName ? 1
    : a.entry.admissionNo < b.entry.admissionNo ? -1 : a.entry.admissionNo > b.entry.admissionNo ? 1 : 0;

/**
 * Rules, in order:
 * 1. A name is needed (titles alone don't count). Otherwise nothing could be told apart.
 * 2. A typed admission number that is in the register finds that person and nobody else. If the typed
 *    name does not fit, the match says so (nameDiffers). It is never accepted silently.
 * 3. Otherwise every entry whose name fits is a candidate. Two or more candidates is a clash:
 *    the outcome is 'ambiguous' and the officer must pick one (see confirmVerification).
 */
export function searchRegister(register: readonly RegisterEntry[], query: AdvocateQuery): SearchResult {
  const queryTokens = nameTokens(query.name);
  if (queryTokens.length === 0) throw new VerificationError('query_name_required');
  const key = query.admissionNo === undefined ? '' : admissionKey(query.admissionNo);

  let matches: AdvocateMatch[] = [];
  if (key !== '') {
    matches = register.filter((entry) => admissionKey(entry.admissionNo) === key).map((entry) => ({
      entry, basis: 'admission_no' as const, nameDiffers: !nameFits(queryTokens, nameTokens(entry.fullName)),
      admissionNoDiffers: false,
    }));
  }
  if (matches.length === 0) {
    matches = register.filter((entry) => nameFits(queryTokens, nameTokens(entry.fullName))).map((entry) => ({
      entry, basis: 'name' as const, nameDiffers: false,
      // a number was typed, and it is not this person's
      admissionNoDiffers: key !== '',
    }));
  }
  matches.sort(byNameThenNumber);
  const outcome: LookupOutcome = matches.length === 0 ? 'none' : matches.length === 1 ? 'single' : 'ambiguous';
  return { matches, outcome };
}
