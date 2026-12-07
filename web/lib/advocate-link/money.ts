// Money typed by an advocate, turned into integer cents. Never a float: "850,000.50" is 85000050,
// and anything else (a sign, an exponent, three decimals, a fraction of a cent) is refused.
import { parseKesToCents } from '../money/kes';
import { LinkError } from './errors';

export function parseKesCents(input: string): number {
  // Up to 11 whole digits, as before: the largest amount is KES 99,999,999,999.99.
  const cents = parseKesToCents(input, 9_999_999_999_999);
  if (cents === null) throw new LinkError('bad_amount');
  return cents;
}

/** The plain form of whole cents, as an advocate would type it: 85000050 -> "850000.50". */
export function formatKesCents(cents: number): string {
  if (!Number.isSafeInteger(cents) || cents < 0) throw new LinkError('bad_amount');
  const whole = Math.floor(cents / 100);
  const fraction = cents % 100;
  return fraction === 0 ? String(whole) : `${whole}.${String(fraction).padStart(2, '0')}`;
}
