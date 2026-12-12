// The warning for a demo day that is already past (Nairobi). Every "today" is passed in, so these tests do not change
// with the real date.
import { describe, expect, it } from 'vitest';
import { DEFAULT_DEMO_DATE } from '../seed/demo-date';
import { nairobiToday, pastDemoDateWarning } from '../seed/past-date';

describe('the warning for a demo day already past', () => {
  it('warns when the demo day is before today, and says what will not show', () => {
    const warning = pastDemoDateWarning('2026-12-10', '2026-12-11');
    expect(warning).toMatch(/2026-12-10/);
    expect(warning).toMatch(/deadline may already be over/);
  });

  it('says nothing for today, or for a later day', () => {
    expect(pastDemoDateWarning('2026-12-14', '2026-12-14')).toBeNull();
    expect(pastDemoDateWarning('2026-12-14', '2026-12-10')).toBeNull();
  });

  it('applies the same rule to the default day: no warning on it, a warning once it is past', () => {
    expect(pastDemoDateWarning(DEFAULT_DEMO_DATE, DEFAULT_DEMO_DATE)).toBeNull();
    expect(pastDemoDateWarning(DEFAULT_DEMO_DATE, '2026-12-15')).not.toBeNull();
  });

  it('takes today in Nairobi, not in UTC: 21:30 UTC on 10 December is already 11 December in Nairobi', () => {
    expect(nairobiToday(new Date('2026-12-10T21:30:00Z'))).toBe('2026-12-11');
    expect(nairobiToday(new Date('2026-12-10T20:30:00Z'))).toBe('2026-12-10');
  });
});
