// The web tracker's own attempt limiter, separate from USSD's (its keys are case-based, not phone-based).
// It uses the same two app settings as USSD: ussdMaxPinAttempts and ussdAttemptWindowMinutes.
// GAP: the count lives in one server process. Several instances each keep their own count, so a database-backed
// limit is needed before more than one instance runs (the same gap as USSD, see lib/channels/attempts.ts).
import { APP_SETTINGS } from '../config/app-settings';
import { AttemptLimiter } from '../channels/attempts';

export const trackerLimiter = new AttemptLimiter(APP_SETTINGS.ussdMaxPinAttempts, APP_SETTINGS.ussdAttemptWindowMinutes * 60_000);
