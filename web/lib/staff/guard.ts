// Who may use a staff page. The access token is checked with the auth service on every request (never
// trusted from the cookie alone), and the role comes from the user's own users row, read with the user's
// token so the database's row-level security applies. Each page passes the roles it allows; the default is
// the three Commission staff roles. An advocate, a complainant or an admin gets no staff session unless a
// page asks for admin explicitly (the dashboard does, WP17).
export const STAFF_ROLES = ['officer', 'senior_officer', 'commissioner'] as const;
export type StaffRole = 'officer' | 'senior_officer' | 'commissioner' | 'admin' | 'advocate' | 'complainant';

export interface GuardDeps {
  /** The auth user id that owns the token, or null when the token is not valid. */
  userId(accessToken: string): Promise<string | null>;
  /** The role on the user's users row, read with the user's own token; null when there is no row. */
  roleOf(accessToken: string, userId: string): Promise<string | null>;
}

export type GuardResult =
  | { status: 'ok'; userId: string; role: StaffRole }
  | { status: 'signed_out' }
  | { status: 'forbidden'; role: string | null };

const KNOWN_ROLES: readonly string[] = ['officer', 'senior_officer', 'commissioner', 'admin', 'advocate', 'complainant'];

export async function checkStaff(
  accessToken: string | undefined,
  deps: GuardDeps,
  allowed: readonly StaffRole[] = STAFF_ROLES,
): Promise<GuardResult> {
  if (!accessToken) return { status: 'signed_out' };
  const userId = await deps.userId(accessToken);
  if (!userId) return { status: 'signed_out' };
  const role = await deps.roleOf(accessToken, userId);
  if (role === null || !KNOWN_ROLES.includes(role) || !allowed.includes(role as StaffRole)) {
    return { status: 'forbidden', role };
  }
  return { status: 'ok', userId, role: role as StaffRole };
}

/** Who may sign in at all. Admin can sign in (to manage accounts and holidays); each page then says which roles it allows. */
export const STAFF_LOGIN_ROLES: readonly StaffRole[] = ['officer', 'senior_officer', 'commissioner', 'admin'];
