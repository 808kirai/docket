// Money typed by an advocate, turned into integer cents. Never a float: "850,000.50" is 85000050,
// and anything else (a sign, an exponent, three decimals, a fraction of a cent) is refused.
import { LinkError } from './errors';

const AMOUNT = /^\d{1,11}(\.\d{1,2})?$/;

export function parseKesCents(input: string): number {
  const text = input.replace(/[,\s]/g, '');
  if (!AMOUNT.test(text)) throw new LinkError('bad_amount');
  const [whole, fraction = ''] = text.split('.');
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents)) throw new LinkError('bad_amount');
  return cents;
}

/** The plain form of whole cents, as an advocate would type it: 85000050 -> "850000.50". */
export function formatKesCents(cents: number): string {
  if (!Number.isSafeInteger(cents) || cents < 0) throw new LinkError('bad_amount');
  const whole = Math.floor(cents / 100);
  const fraction = cents % 100;
  return fraction === 0 ? String(whole) : `${whole}.${String(fraction).padStart(2, '0')}`;
}
