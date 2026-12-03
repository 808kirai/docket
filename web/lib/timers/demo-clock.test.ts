import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import { effectiveNow } from '../clock';
import { isDemoMode, skipDemoClock } from './demo-clock';

describe('skipDemoClock', () => {
  it('does nothing unless DEMO_MODE is on: the database is not even asked', async () => {
    const skip = vi.fn(async () => 15);
    await expect(skipDemoClock({ days: 15, demoMode: false, skip })).rejects.toMatchObject({ code: 'demo_mode_off' });
    expect(skip).not.toHaveBeenCalled();
  });

  it('asks the database for a whole number of days from 1 to 365', async () => {
    const skip = vi.fn(async (days: number) => days);
    for (const days of [0, -1, 1.5, 366, Number.NaN, Number.POSITIVE_INFINITY]) {
      await expect(skipDemoClock({ days, demoMode: true, skip }), String(days)).rejects.toMatchObject({ code: 'demo_clock_days' });
    }
    expect(skip).not.toHaveBeenCalled();
    expect(await skipDemoClock({ days: 15, demoMode: true, skip })).toBe(15);
    expect(await skipDemoClock({ days: 365, demoMode: true, skip })).toBe(365);
  });

  it('only the exact text true turns demo mode on', () => {
    expect(isDemoMode({ DEMO_MODE: 'true' })).toBe(true);
    for (const value of [undefined, '', 'false', 'TRUE', '1', 'yes', ' true']) expect(isDemoMode({ DEMO_MODE: value }), String(value)).toBe(false);
  });
});

describe('effectiveNow', () => {
  const real = new Date('2026-12-10T09:30:00Z');

  it('is the real time while the demo clock is off, whatever the offset', () => {
    expect(effectiveNow(real, { enabled: false, offsetDays: 15 })).toEqual(real);
  });

  it('adds whole days while it is on', () => {
    expect(effectiveNow(real, { enabled: true, offsetDays: 15 }).toISOString()).toBe('2026-12-25T09:30:00.000Z');
    expect(effectiveNow(real, { enabled: true, offsetDays: 0 })).toEqual(real);
  });

  it('P: the offset only ever moves it forward, by exactly that many days', () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: 365 }), fc.integer({ min: 0, max: 365 }), (a, b) => {
      const at = (days: number) => effectiveNow(real, { enabled: true, offsetDays: days }).getTime();
      expect(at(a) - real.getTime()).toBe(a * 86_400_000);
      expect(at(a) <= at(b)).toBe(a <= b);
    }), { numRuns: 200 });
  });
});
