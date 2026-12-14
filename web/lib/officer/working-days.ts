// The working days an officer gives the advocate to answer (R03), as typed in the route form. Whole digits only:
// "10" is read; "10.5", "1e1", "-3", "ten" and an empty field are not. The upper limit is an app setting, not law.
import { APP_SETTINGS } from '../config/app-settings';

/** The number of working days, or null when the text is not a whole number from 1 to the app setting's limit. */
export function parseWorkingDays(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const days = Number(trimmed);
  if (!Number.isSafeInteger(days)) return null;
  if (days < 1 || days > APP_SETTINGS.maxAnswerWorkingDays) return null;
  return days;
}

/** True for a number of working days the route may use: a whole number from 1 to the app setting's limit. */
export function isWorkingDays(days: number): boolean {
  return Number.isSafeInteger(days) && days >= 1 && days <= APP_SETTINGS.maxAnswerWorkingDays;
}
