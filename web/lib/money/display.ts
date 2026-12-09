// How an amount is shown to a person: "KSh 45,000", or "KSh 45,000.50" when there are cents. From integer cents
// only; no float arithmetic. Typing and round-tripping amounts use the plain forms in lib/money/kes.ts and
// lib/advocate-link/money.ts, not this.
export function formatKsh(cents: number): string {
  if (!Number.isSafeInteger(cents) || cents < 0) {
    throw new RangeError('amount must be a whole, non-negative number of cents');
  }
  const rest = cents % 100;
  const shillings = (cents - rest) / 100;
  const grouped = String(shillings).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return rest === 0 ? `KSh ${grouped}` : `KSh ${grouped}.${String(rest).padStart(2, '0')}`;
}
