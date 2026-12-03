// Runs before the staff pages. When the access token is missing or about to expire, it trades the
// refresh token for a new pair and passes the new cookies on to the page in the same request (a page
// cannot set cookies itself). Two requests that both need a refresh share one refresh (rotation.ts). If the
// refresh fails, the session cookies are cleared, and the page sends the user to sign in.
import { NextResponse, type NextRequest } from 'next/server';
import { REFRESH_COOKIE, ACCESS_COOKIE, cookieOptions, needsRefresh, withSessionCookies } from './lib/staff/session';
import { staffServices } from './lib/staff/services';

export async function proxy(request: NextRequest) {
  const access = request.cookies.get(ACCESS_COOKIE)?.value;
  const refresh = request.cookies.get(REFRESH_COOKIE)?.value;
  if (!refresh || !needsRefresh(access, Date.now())) return NextResponse.next();

  const production = process.env.NODE_ENV === 'production';
  try {
    const tokens = await staffServices().rotation.refreshOnce(refresh);
    const headers = new Headers(request.headers);
    headers.set('cookie', withSessionCookies(request.headers.get('cookie') ?? '', { access: tokens.accessToken, refresh: tokens.refreshToken }));
    const response = NextResponse.next({ request: { headers } });
    response.cookies.set(ACCESS_COOKIE, tokens.accessToken, cookieOptions(production));
    response.cookies.set(REFRESH_COOKIE, tokens.refreshToken, cookieOptions(production));
    return response;
  } catch {
    const response = NextResponse.next();
    response.cookies.set(ACCESS_COOKIE, '', { ...cookieOptions(production), maxAge: 0 });
    response.cookies.set(REFRESH_COOKIE, '', { ...cookieOptions(production), maxAge: 0 });
    return response;
  }
}

export const config = {
  matcher: ['/staff/:path*', '/sw/staff/:path*'],
};
