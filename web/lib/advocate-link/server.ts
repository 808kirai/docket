// The server's own access to the database for the advocate pages: the service key and the link secret,
// read from the environment here and nowhere else. Only server code imports this file.
import { LinkError } from './errors';
import type { LinkConfig } from './link';
import { createRest, type Rest } from './rest';

export function linkServices(env: NodeJS.ProcessEnv = process.env): { rest: Rest; config: LinkConfig } {
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) throw new LinkError('db_failed');
  return {
    rest: createRest({ url, serviceKey }),
    config: { secret: env.MAGIC_LINK_SECRET ?? '' },
  };
}
