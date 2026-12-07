import { describe, expect, it } from 'vitest';
import en from '../i18n/en.json';
import sw from '../i18n/sw.json';
import { FLOW_DIRECTIONS } from '../ledger/rows';
import { directionKey, reviewErrorKey, reviewStatusOf, type ReviewErrorCode } from './statement-review';

describe('the review status a page is sent back with', () => {
  it('a saved count is shown as that count', () => {
    expect(reviewStatusOf({ review: 'saved', saved: '3' })).toEqual({ kind: 'saved', saved: 3 });
  });

  it('a saved count that is not a plain number is not shown', () => {
    expect(reviewStatusOf({ review: 'saved', saved: '3; drop' })).toBeNull();
    expect(reviewStatusOf({ review: 'saved' })).toBeNull();
  });

  it('an error is its code, with the row when the code names one', () => {
    expect(reviewStatusOf({ review: 'invalid_row', row: '7' })).toEqual({ kind: 'error', code: 'invalid_row', row: 7 });
    expect(reviewStatusOf({ review: 'direction_missing' })).toEqual({ kind: 'error', code: 'direction_missing', row: null });
  });

  it('anything else in the query is ignored', () => {
    expect(reviewStatusOf({ review: 'nope' })).toBeNull();
    expect(reviewStatusOf({ review: 'invalid_row', row: '0' })).toEqual({ kind: 'error', code: 'invalid_row', row: null });
    expect(reviewStatusOf({})).toBeNull();
  });
});

describe('the words the review uses', () => {
  const codes: ReviewErrorCode[] = ['bad_request', 'forbidden', 'none_picked', 'direction_missing', 'invalid_row', 'already_saved', 'db_failed'];

  it('every error code has a message in English and in Kiswahili', () => {
    for (const code of codes) {
      const key = reviewErrorKey(code);
      expect(en[key], `en ${key}`).toBeTruthy();
      expect(sw[key], `sw ${key}`).toBeTruthy();
    }
  });

  it('each of the four directions has a label in English and in Kiswahili, and there is no default among them', () => {
    expect(FLOW_DIRECTIONS).toHaveLength(4);
    for (const direction of FLOW_DIRECTIONS) {
      const key = directionKey(direction);
      expect(en[key], `en ${key}`).toBeTruthy();
      expect(sw[key], `sw ${key}`).toBeTruthy();
    }
    expect(en['officer.review.direction.none']).toBeTruthy();
  });

  it('the review wording never says fake, fraud, rejected by AI or verified authentic', () => {
    for (const [key, value] of [...Object.entries(en), ...Object.entries(sw)]) {
      if (!key.startsWith('officer.review.')) continue;
      expect(value, key).not.toMatch(/\bfake\b|\bfraud\b|rejected by AI|verified authentic/i);
    }
  });
});
