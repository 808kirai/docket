// The answer form's submit. The redirect carries only a code: done, a link or answer code, or db_failed.
// The database's text and the token never appear in the redirect's code; the token comes from the form.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LinkError } from '../../../lib/advocate-link/errors';

class RedirectSignal extends Error {
  constructor(readonly to: string) { super('NEXT_REDIRECT'); }
}

vi.mock('next/navigation', () => ({
  redirect: (to: string) => { throw new RedirectSignal(to); },
}));

const services = vi.hoisted(() => ({ submit: vi.fn(), linkServices: vi.fn() }));
vi.mock('../../../lib/advocate-link/server', () => ({ linkServices: services.linkServices }));
vi.mock('../../../lib/advocate-link/link', () => ({ submitAnswer: services.submit }));
vi.mock('../../../lib/advocate-link/form', () => ({
  answerFromForm: vi.fn(() => ({ lines: [] })),
  lineIdsFromField: vi.fn(() => []),
}));

import { submitReply } from './actions';

const TOKEN = 'a'.repeat(43);

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

async function redirectOf(work: Promise<void>): Promise<string> {
  try {
    await work;
  } catch (error) {
    if (error instanceof RedirectSignal) return error.to;
    throw error;
  }
  throw new Error('expected a redirect');
}

beforeEach(() => {
  vi.clearAllMocks();
  services.linkServices.mockReturnValue({ rest: {}, config: {} });
  services.submit.mockResolvedValue(undefined);
});

describe('submitReply', () => {
  it('a saved answer goes back to the English page with done=1', async () => {
    expect(await redirectOf(submitReply(form({ token: TOKEN, lang: 'en', submission_id: 's1' })))).toBe(`/respond/${TOKEN}?done=1`);
  });

  it('a saved answer goes back to the Kiswahili page with done=1', async () => {
    expect(await redirectOf(submitReply(form({ token: TOKEN, lang: 'sw', submission_id: 's1' })))).toBe(`/sw/respond/${TOKEN}?done=1`);
  });

  it('the token used is the one from the form', async () => {
    await redirectOf(submitReply(form({ token: TOKEN, lang: 'en', submission_id: 's1' })));
    expect(services.submit).toHaveBeenCalledWith({}, {}, expect.objectContaining({ token: TOKEN, submissionId: 's1' }));
  });

  it('a link or answer error goes back with its own code', async () => {
    services.submit.mockRejectedValue(new LinkError('case_not_open'));
    expect(await redirectOf(submitReply(form({ token: TOKEN, lang: 'en' })))).toBe(`/respond/${TOKEN}?error=case_not_open`);
  });

  it('any other error goes back as db_failed, and the redirect never carries its text', async () => {
    services.submit.mockRejectedValue(new Error('ledger row 42 for Jane Example: secret detail'));
    const to = await redirectOf(submitReply(form({ token: TOKEN, lang: 'sw' })));
    expect(to).toBe(`/sw/respond/${TOKEN}?error=db_failed`);
    expect(to).not.toContain('Jane');
    expect(to).not.toContain('secret');
  });

  it('a token with characters that need escaping is escaped in the redirect', async () => {
    const to = await redirectOf(submitReply(form({ token: 'x y/z', lang: 'en' })));
    expect(to).toBe('/respond/x%20y%2Fz?done=1');
  });
});
