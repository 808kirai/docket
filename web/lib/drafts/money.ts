// KES amounts for a draft, from integer cents. No float arithmetic: the cents are split with integer
// division and the shillings are grouped in threes.
export function formatKes(cents: number): string {
  if (!Number.isSafeInteger(cents) || cents < 0) throw new RangeError('amount must be a whole, non-negative number of cents');
  const shillings = Math.floor(cents / 100);
  const rest = cents % 100;
  return `KES ${String(shillings).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${String(rest).padStart(2, '0')}`;
}
