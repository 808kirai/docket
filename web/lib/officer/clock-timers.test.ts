// The clock's status for a timer-job failure: a query value we know, and a line in both languages.
import { describe, expect, it } from 'vitest';
import en from '../i18n/en.json';
import sw from '../i18n/sw.json';
import { clockMessageKey, clockStatusOf } from './clock';

describe('the timers_failed clock status', () => {
  it('is a status the page reads, and its line exists in English and Kiswahili', () => {
    expect(clockStatusOf('timers_failed')).toBe('timers_failed');
    const key = clockMessageKey('timers_failed');
    expect(en[key]).toBeTruthy();
    expect(sw[key]).toBeTruthy();
  });

  it('an unknown value is still no status', () => {
    expect(clockStatusOf('timers_done_wrongly')).toBeNull();
  });
});

describe('the timers_failed status reads its own line', () => {
  it('clockMessageKey points at officer.clock.timers_failed, not the generic error line', () => {
    expect(clockMessageKey('timers_failed')).toBe('officer.clock.timers_failed');
    expect(en['officer.clock.timers_failed']).not.toBe(en['officer.clock.error']);
  });
});
