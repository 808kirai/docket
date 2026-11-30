// Creates the demo logins through Supabase's Auth admin API. Safe to repeat: an existing login keeps
// its id and gets its email and password set again.
import { codeOf, PlainError } from './hosted';

export interface Login { id: string; email: string }

type Fetch = typeof fetch;

export async function ensureLogins(
  logins: readonly Login[], supabaseUrl: string, secretKey: string, password: string, fetchFn: Fetch = fetch,
): Promise<void> {
  const call = async (method: string, path: string, body?: unknown): Promise<Response> => {
    try {
      return await fetchFn(`${supabaseUrl.replace(/\/$/, '')}/auth/v1/admin/users${path}`, {
        method,
        headers: { apikey: secretKey, authorization: `Bearer ${secretKey}`, 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch (error) {
      throw new PlainError(`Could not reach Supabase Auth (${codeOf(error)}). Check NEXT_PUBLIC_SUPABASE_URL.`);
    }
  };

  for (const { id, email } of logins) {
    const account = { email, password, email_confirm: true };
    const found = await call('GET', `/${id}`);
    let response: Response;
    if (found.status === 404) response = await call('POST', '', { id, ...account });
    else if (found.ok) response = await call('PUT', `/${id}`, account);
    else response = found;

    if (!response.ok) throw new PlainError(`Supabase Auth refused the login ${email} (HTTP ${response.status}).`);
    const saved = (await response.json()) as { id?: string };
    if (saved.id !== id) throw new PlainError(`Supabase Auth gave ${email} a different id than asked for.`);
  }
}
