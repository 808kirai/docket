import { describe, expect, it } from 'vitest';
import en from '../i18n/en.json';
import sw from '../i18n/sw.json';
import { CLOCK_DAY_CHOICES, clockMessageKey, clockStatusOf, type ClockStatus } from './clock';

describe('the demo clock control: the status a move returns', () => {
  it('accepts the four statuses a move can return, and nothing else', () => {
    expect(clockStatusOf('done')).toBe('done');
    expect(clockStatusOf('off')).toBe('off');
    expect(clockStatusOf('days')).toBe('days');
    expect(clockStatusOf('error')).toBe('error');
    expect(clockStatusOf('DONE')).toBeNull();
    expect(clockStatusOf('')).toBeNull();
    expect(clockStatusOf('done; drop table')).toBeNull();
    expect(clockStatusOf(undefined)).toBeNull();
    expect(clockStatusOf(null)).toBeNull();
  });

  it('every status has a message in English and in Kiswahili', () => {
    const statuses: ClockStatus[] = ['done', 'off', 'days', 'error'];
    for (const status of statuses) {
      const key = clockMessageKey(status);
      expect(en[key], `en ${key}`).toBeTruthy();
      expect(sw[key], `sw ${key}`).toBeTruthy();
    }
  });
});

describe('the demo clock control: the day choices', () => {
  it('offers whole days only, from 1 to 365 (the database limit)', () => {
    for (const days of CLOCK_DAY_CHOICES) {
      expect(Number.isInteger(days)).toBe(true);
      expect(days).toBeGreaterThanOrEqual(1);
      expect(days).toBeLessThanOrEqual(365);
    }
  });
});
