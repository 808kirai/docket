// The message key on the staff sign-in page for each sign-in error code. Pure: no component imports, so it can be
// tested on its own. A code that is not in the table (a value typed into the address bar, say) shows the generic
// "could not check your sign-in" message, as before.
import type { MessageKey } from '../i18n';

const SIGN_IN_ERROR_KEYS: Readonly<Record<string, MessageKey>> = {
  invalid_credentials: 'staff.error.invalid_credentials',
  not_staff: 'staff.error.not_staff',
  session_ended: 'staff.error.session_ended',
  auth_failed: 'staff.error.auth_failed',
  rate_limited: 'staff.error.rate_limited',
};

export function signInErrorKey(code: string): MessageKey {
  return Object.hasOwn(SIGN_IN_ERROR_KEYS, code) ? SIGN_IN_ERROR_KEYS[code]! : 'staff.error.auth_failed';
}
