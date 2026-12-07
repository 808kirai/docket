// Times are stored in UTC and shown in Africa/Nairobi (CLAUDE.md). Dates are YYYY-MM-DD in Nairobi.
const DATE = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit' });
const TIME = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** The Nairobi calendar date of an instant, as YYYY-MM-DD. */
export function formatNairobiDate(instant: string): string {
  const time = Date.parse(instant);
  if (Number.isNaN(time)) throw new RangeError('not a time');
  return DATE.format(new Date(time));
}

/** The Nairobi date and time of an instant, as YYYY-MM-DD HH:MM. */
export function formatNairobiDateTime(instant: string): string {
  const time = Date.parse(instant);
  if (Number.isNaN(time)) throw new RangeError('not a time');
  const parts = Object.fromEntries(TIME.formatToParts(new Date(time)).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}
