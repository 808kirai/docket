// The adapters. A new register (a real one, later) is a new adapter with the same shape.
// Nothing here logs: a name or number never reaches a log line.
import { MANUAL_LINKS } from './manual-links';
import { searchRegister } from './match';
import { MOCK_REGISTER } from './mock-register';
import { nameTokens } from './normalize';
import type { AdvocateQuery, ManualCheck, RegisterEntry, RegisterLookup, VerificationAdapter } from './types';
import { VerificationError } from './types';

interface Options { now?: () => Date }

/** Looks a person up in the mock register. Returns candidates only. */
export function createMockAdapter(
  options: Options & { register?: readonly RegisterEntry[] } = {},
): VerificationAdapter<RegisterLookup> {
  const register = options.register ?? MOCK_REGISTER;
  const now = options.now ?? (() => new Date());
  return {
    id: 'mock',
    async lookup(query: AdvocateQuery): Promise<RegisterLookup> {
      const { matches, outcome } = searchRegister(register, query);
      return { kind: 'register', adapter: 'mock', query, matches, outcome, checkedAt: now().toISOString() };
    },
  };
}

/**
 * LSK and the Judiciary are checked by hand: this adapter searches nothing. It hands back the official
 * link, and the officer reports what they found (ManualFinding in confirmVerification).
 */
export function createManualAdapter(
  id: 'lsk_manual' | 'judiciary_manual',
  options: Options = {},
): VerificationAdapter<ManualCheck> {
  const now = options.now ?? (() => new Date());
  return {
    id,
    async lookup(query: AdvocateQuery): Promise<ManualCheck> {
      if (nameTokens(query.name).length === 0) throw new VerificationError('query_name_required');
      return { kind: 'manual', adapter: id, query, links: [...MANUAL_LINKS[id]], checkedAt: now().toISOString() };
    },
  };
}
