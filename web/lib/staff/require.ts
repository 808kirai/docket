// The guard a staff page calls first. Server-only: it reads the request's cookies and redirects.
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { type Lang } from '../i18n';
import { checkStaff, STAFF_LOGIN_ROLES, STAFF_ROLES, type GuardResult, type StaffRole } from './guard';
import { landingForResult } from './landing';
import { ACCESS_COOKIE } from './session';
import { staffServices } from './services';

export function signInPath(lang: Lang): string {
  return lang === 'sw' ? '/sw/staff/sign-in' : '/staff/sign-in';
}

/** The page a signed-in staff member should be on instead of the sign-in form, or null to show the form. */
export async function landingIfSignedIn(lang: Lang): Promise<string | null> {
  const jar = await cookies();
  const result = await checkStaff(jar.get(ACCESS_COOKIE)?.value, staffServices().deps(), STAFF_LOGIN_ROLES);
  return landingForResult(result, lang);
}

/**
 * Returns the staff member, or sends a signed-out visitor to sign in (and back to `path` afterwards).
 * A signed-in user without an allowed role gets the 'forbidden' result, for the page to explain.
 */
export async function requireStaff(lang: Lang, path: string, allowed: readonly StaffRole[] = STAFF_ROLES): Promise<Exclude<GuardResult, { status: 'signed_out' }>> {
  const jar = await cookies();
  const result = await checkStaff(jar.get(ACCESS_COOKIE)?.value, staffServices().deps(), allowed);
  if (result.status === 'signed_out') {
    redirect(`${signInPath(lang)}?next=${encodeURIComponent(path)}`);
  }
  return result;
}
