'use server';
// Staff sign-in and sign-out, shared by the English and Kiswahili pages. Server-side only: the tokens
// go straight into httpOnly cookies and never reach the page. Redirects carry a code, never the auth text.
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { allowRequest, clientIp } from '../../../lib/rate-limit/shared';
import { StaffError } from '../../../lib/staff/errors';
import { checkStaff, STAFF_LOGIN_ROLES } from '../../../lib/staff/guard';
import { safeNextPath } from '../../../lib/staff/next-path';
import { ACCESS_COOKIE, cookieOptions, REFRESH_COOKIE } from '../../../lib/staff/session';
import { staffServices } from '../../../lib/staff/services';
import { signInPath } from '../../../lib/staff/require';

function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === 'string' ? value : '';
}

function homePath(lang: string): string {
  return lang === 'sw' ? '/sw/staff' : '/staff';
}

export async function signIn(formData: FormData): Promise<void> {
  const lang = field(formData, 'lang') === 'sw' ? 'sw' : 'en';
  const next = safeNextPath(field(formData, 'next'), homePath(lang));
  let code: string | null = null;
  try {
    // Tries per IP address, counted by every server instance, before the password is sent anywhere. The auth
    // service sees only this server's address, so its own limit cannot tell one visitor from another.
    if (!(await allowRequest([{ kind: 'staff_signin_ip', value: clientIp(await headers()) }]))) throw new StaffError('rate_limited');
    const services = staffServices();
    const tokens = await services.auth.signIn(field(formData, 'email'), field(formData, 'password'));
    const check = await checkStaff(tokens.accessToken, services.deps(), STAFF_LOGIN_ROLES);
    if (check.status !== 'ok') {
      await services.auth.signOut(tokens.accessToken);
      code = 'not_staff';
    } else {
      const jar = await cookies();
      const production = process.env.NODE_ENV === 'production';
      jar.set(ACCESS_COOKIE, tokens.accessToken, cookieOptions(production));
      jar.set(REFRESH_COOKIE, tokens.refreshToken, cookieOptions(production));
    }
  } catch (error) {
    code = error instanceof StaffError ? error.code : 'auth_failed';
  }
  if (code) redirect(`${signInPath(lang === 'sw' ? 'sw' : 'en')}?error=${code}&next=${encodeURIComponent(next)}`);
  redirect(next);
}

export async function signOut(formData: FormData): Promise<void> {
  const lang = field(formData, 'lang') === 'sw' ? 'sw' : 'en';
  const jar = await cookies();
  const access = jar.get(ACCESS_COOKIE)?.value;
  if (access) await staffServices().auth.signOut(access);
  jar.delete(ACCESS_COOKIE);
  jar.delete(REFRESH_COOKIE);
  redirect(signInPath(lang));
}
