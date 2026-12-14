// A demo day that is already past, in Nairobi. Nothing is refused for it: CI seeds with the default date, and the
// seed still runs. The warning says what will not show: Brian's answer deadline may already be over, so the demo
// clock steps may show nothing new. "Today" is passed in, so the check never depends on the real date in a test.

/** Today's date in Africa/Nairobi, as YYYY-MM-DD, for a given instant. */
export function nairobiToday(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** The warning to print before a seed, or null when the demo day is today or later. Both dates are YYYY-MM-DD. */
export function pastDemoDateWarning(demoDate: string, todayNairobi: string): string | null {
  if (demoDate >= todayNairobi) return null;
  return `Warning: the demo day ${demoDate} is before today (${todayNairobi}, Africa/Nairobi). Brian's answer deadline may already be over, so the demo clock may show nothing new. Seed for a day that is today or later to present the script.`;
}
