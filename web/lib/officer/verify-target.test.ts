// The advocate verification panel is shown on the case page only when its target can be read. A read that fails is
// logged by code, never with the case id, and the page renders the panel from the target on both language pages.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LinkError } from '../advocate-link/errors';
import type { Rest } from '../advocate-link/rest';
import { verificationTargetOrNull } from './verify';

const CASE = '66666666-6666-4666-8666-666666666666';
const ADVOCATE = '77777777-7777-4777-8777-777777777777';

function rest(failing: string[] = []): Rest {
  return {
    async select(table) {
      if (failing.includes(table)) throw new LinkError('db_failed');
      if (table === 'cases') return [{ advocate_id: ADVOCATE, respondent_type: 'advocate', respondent_linked_to_firm: false }];
      if (table === 'advocates') return [{ id: ADVOCATE, full_name: 'Synthetic Advocate', admission_no: 'A-1', on_roll: true, practising_status: 'current', verification_source: 'mock', verified_at: null }];
      return [];
    },
    async insert() { throw new Error('the page never writes'); },
    async rpc() { throw new Error('the page never writes'); },
  };
}

afterEach(() => vi.restoreAllMocks());

describe('the verification panel target on a case page', () => {
  it('is returned when the case and its advocate can be read', async () => {
    const target = await verificationTargetOrNull(rest(), CASE);
    expect(target).toMatchObject({ caseId: CASE, advocate: { id: ADVOCATE, fullName: 'Synthetic Advocate' } });
  });

  it('is null when a read fails, and the log names the code but not the case', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await verificationTargetOrNull(rest(['advocates']), CASE)).toBeNull();
    const text = log.mock.calls.map((args) => args.join(' ')).join('\n');
    expect(text).toContain('db_failed');
    expect(text).not.toContain(CASE);
    expect(text).not.toContain(ADVOCATE);
  });

  it('both case pages render the panel from that target, in English and Kiswahili', () => {
    for (const path of ['app/(en)/staff/cases/[id]/page.tsx', 'app/(sw)/sw/staff/cases/[id]/page.tsx']) {
      const page = readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
      expect(page, path).toMatch(/\{verification \? <VerificationPanel /);
      expect(page, path).toContain('query.error === "verify" ? null');
    }
  });
});
