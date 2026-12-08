// Staff sign-in errors. Each carries a code, and the message is the code: no password, token or
// text from the auth service is ever put into an error.
export const STAFF_CODES = [
  'invalid_credentials', // a wrong password or an unknown email: the same answer for both
  'not_staff', // signed in, but the account is not a Commission staff role for this page
  'session_ended', // the refresh token was refused: sign in again
  'auth_failed', // the auth service could not be reached or failed (a network error or a server error)
  'rate_limited', // the auth service is asking for a pause after too many sign-in tries: wait, then try again
  'secret_missing', // a server setting is missing
] as const;
export type StaffCode = (typeof STAFF_CODES)[number];

export class StaffError extends Error {
  readonly code: StaffCode;

  constructor(code: StaffCode) {
    super(code);
    this.name = 'StaffError';
    this.code = code;
  }
}
