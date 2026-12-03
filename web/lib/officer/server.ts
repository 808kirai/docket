// The officer's connection to the database: the signed-in officer's own token, so row-level security applies.
// Server-only: it reads the staff cookie. Officers are the two officer roles (app.is_officer, 0004).
import { cookies } from 'next/headers';
import { createRestAs, type Rest } from '../advocate-link/rest';
import { ACCESS_COOKIE } from '../staff/session';

export const OFFICER_ROLES = ['officer', 'senior_officer'] as const;

export async function officerRest(): Promise<Rest> {
  const token = (await cookies()).get(ACCESS_COOKIE)?.value ?? '';
  return createRestAs({
    url: process.env.NEXT_PUBLIC_SUPABASE_URL ?? '',
    anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '',
    accessToken: token,
  });
}
