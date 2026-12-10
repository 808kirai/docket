// The rule for running the timer job after a demo clock skip: once, in demo mode, after a counted skip only.
import { describe, expect, it, vi } from 'vitest';
import { timersAfterSkip } from './after-skip';

describe('timersAfterSkip', () => {
  it('runs the job exactly once after a counted skip in demo mode', async () => {
    const run = vi.fn(async () => ({}));
    expect(await timersAfterSkip({ demoMode: true, skipped: true, run })).toBeNull();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('does not run the job when the skip did not count', async () => {
    const run = vi.fn(async () => ({}));
    expect(await timersAfterSkip({ demoMode: true, skipped: false, run })).toBeNull();
    expect(run).not.toHaveBeenCalled();
  });

  it('does not run the job outside demo mode', async () => {
    const run = vi.fn(async () => ({}));
    expect(await timersAfterSkip({ demoMode: false, skipped: true, run })).toBeNull();
    expect(run).not.toHaveBeenCalled();
  });

  it('a failing job is reported as timers_failed, and does not throw', async () => {
    const run = vi.fn(async () => { throw new Error('anything the database said'); });
    expect(await timersAfterSkip({ demoMode: true, skipped: true, run })).toBe('timers_failed');
  });
});
