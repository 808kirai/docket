import { describe, it, expect } from 'vitest';
import { APP_SETTINGS } from './app-settings';
import * as LEGAL from '../rules/constants';

describe('G2 app settings stay separate from legal constants', () => {
  it('no app setting reuses a legal constant name', () => {
    const legalNames = Object.keys(LEGAL).map((k) => k.toLowerCase());
    for (const key of Object.keys(APP_SETTINGS)) expect(legalNames).not.toContain(key.toLowerCase());
  });
  it('reminder fractions are inside the window and in order', () => {
    const r = APP_SETTINGS.reminderAtFractions;
    expect(r.every((f) => f > 0 && f < 1)).toBe(true);
    expect([...r].sort((a, b) => a - b)).toEqual([...r]);
  });
});
