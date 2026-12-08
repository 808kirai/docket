// The limiter's memory: keys whose tries are all past the window are swept out once the map is past its cap.
// Kept in its own file so the existing attempts tests are not touched.
import { describe, expect, it } from 'vitest';
import { AttemptLimiter, MAX_TRACKED_KEYS } from './attempts';

const WINDOW_MS = 60_000;

describe('the limiter does not grow without limit', () => {
  it('sweeps out the old keys once the map is past its cap, and keeps the recent ones', () => {
    let now = 0;
    const limiter = new AttemptLimiter(3, WINDOW_MS, () => now);
    const old = Array.from({ length: MAX_TRACKED_KEYS + 1 }, (_, i) => `track:old-${i}`);
    for (const key of old) limiter.recordFailure([key]);
    expect(limiter.trackedKeys).toBe(MAX_TRACKED_KEYS + 1);

    now = WINDOW_MS + 1; // every old key's only try is now outside the window
    limiter.recordFailure(['track:new']);
    expect(limiter.trackedKeys).toBe(1);
    expect(limiter.isLocked(['track:new'])).toBe(false);
  });

  it('keeps every key whose try is still inside the window, even past the cap', () => {
    let now = 0;
    const limiter = new AttemptLimiter(3, WINDOW_MS, () => now);
    const filler = Array.from({ length: MAX_TRACKED_KEYS + 1 }, (_, i) => `track:filler-${i}`);
    for (const key of filler) limiter.recordFailure([key]);

    now = WINDOW_MS - 1; // every try is still inside the window, so the sweep removes nothing
    limiter.recordFailure(['track:busy']);
    expect(limiter.trackedKeys).toBe(MAX_TRACKED_KEYS + 2);
    expect(limiter.isLocked(['track:busy'])).toBe(false);
  });

  it('keeps a key that has an old try and live tries, so a live lockout is not forgotten', () => {
    let now = 0;
    const limiter = new AttemptLimiter(3, WINDOW_MS, () => now);
    limiter.recordFailure(['track:mixed']); // an old try, at time 0
    now = WINDOW_MS - 100;
    for (let i = 0; i < 3; i += 1) limiter.recordFailure(['track:mixed']); // three live tries
    const filler = Array.from({ length: MAX_TRACKED_KEYS }, (_, i) => `track:filler-${i}`);
    for (const key of filler) limiter.recordFailure([key]);

    now = WINDOW_MS + 50; // the time-0 try is outside the window now; the three live tries are inside it
    limiter.recordFailure(['track:other']); // past the cap, so the sweep runs
    expect(limiter.isLocked(['track:mixed'])).toBe(true);
    expect(limiter.trackedKeys).toBe(MAX_TRACKED_KEYS + 2); // mixed, the fillers and other: nothing dropped
  });

  it('does nothing below the cap', () => {
    const limiter = new AttemptLimiter(3, WINDOW_MS, () => 0);
    limiter.recordFailure(['track:a']);
    limiter.recordFailure(['track:b']);
    expect(limiter.trackedKeys).toBe(2);
  });
});
