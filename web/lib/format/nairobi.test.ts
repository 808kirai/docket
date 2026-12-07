// Times are stored in UTC and shown in Africa/Nairobi (UTC+3, no daylight saving). 21:30 UTC is the next
// calendar day in Nairobi, so a due time stored that way must show the next date.
import { describe, expect, it } from 'vitest';
import { formatNairobiDate, formatNairobiDateTime } from './nairobi';

describe('Nairobi dates', () => {
  it('21:30 UTC shows the next calendar day in Nairobi', () => {
    expect(formatNairobiDate('2026-12-05T21:30:00Z')).toBe('2026-12-06');
    expect(formatNairobiDateTime('2026-12-05T21:30:00Z')).toBe('2026-12-06 00:30');
  });

  it('20:59 UTC is still the same day in Nairobi', () => {
    expect(formatNairobiDate('2026-12-05T20:59:00Z')).toBe('2026-12-05');
    expect(formatNairobiDateTime('2026-12-05T20:59:00Z')).toBe('2026-12-05 23:59');
  });

  it('refuses something that is not a time', () => {
    expect(() => formatNairobiDate('not a time')).toThrow(RangeError);
    expect(() => formatNairobiDateTime('not a time')).toThrow(RangeError);
  });
});
