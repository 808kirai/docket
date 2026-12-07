// The staff login's connections, built from the environment. Only server code imports this file.
// One set per process: the refresh sharing (rotation.ts) only works if every request uses the same one.
import { createRestAs } from '../advocate-link/rest';
import { createAuth } from './auth';
import type { GuardDeps } from './guard';
import { createRotation } from './rotation';

const cache = new Map<string, ReturnType<typeof build>>();

function build(url: string, anonKey: string) {
  const auth = createAuth({ url, anonKey });
  const rotation = createRotation({ refresh: (token) => auth.refresh(token) });

  /** Guard lookups for one request, as the user whose token is given (row-level security applies). */
  function deps(): GuardDeps {
    return {
      userId: (token) => auth.userId(token),
      roleOf: async (token, userId) => {
        const rest = createRestAs({ url, anonKey, accessToken: token });
        const rows = await rest.select('users', `select=role&id=eq.${userId}&limit=1`);
        const role = rows[0]?.role;
        return typeof role === 'string' ? role : null;
      },
    };
  }

  return { auth, rotation, deps };
}

export function staffServices(env: NodeJS.ProcessEnv = process.env) {
  const url = env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  const anonKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';
  const key = `${url}|${anonKey}`;
  let services = cache.get(key);
  if (!services) {
    services = build(url, anonKey);
    cache.set(key, services);
  }
  return services;
}
