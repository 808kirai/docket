// The tracker's server action with the database and the limiter replaced by fakes. It checks what the page is
// given back: the words in the case's own language, and nothing for a refused or unavailable check.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../../lib/i18n';
import { checkCase, type TrackState } from './actions';

const fake = vi.hoisted(() => ({
  serviceEnv: vi.fn(),
  checkPin: vi.fn(),
  getCase: vi.fn(),
  limiter: { isLocked: vi.fn(), recordFailure: vi.fn(), undo: vi.fn() },
}));

vi.mock('../../../lib/channels/db', () => ({
  serviceEnv: fake.serviceEnv,
  checkTrackingPinRpc: () => fake.checkPin,
  getCaseRpc: () => fake.getCase,
}));
vi.mock('../../../lib/track/limiter', () => ({ trackerLimiter: fake.limiter }));

const IDLE: TrackState = { state: 'idle' };
const CASE_ID = '11111111-2222-3333-4444-555555555555';

function form(fields: Record<string, string | File | null>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    if (value !== null) data.set(name, value);
  }
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
  fake.serviceEnv.mockReturnValue({ url: 'https://example.invalid', key: 'k' });
  fake.limiter.isLocked.mockReturnValue(false);
  fake.checkPin.mockResolvedValue(CASE_ID);
  fake.getCase.mockResolvedValue({ status: 'received', language: 'en' });
});

describe('the tracker action', () => {
  it('(a) with the service settings missing, it is unavailable and the limiter is not asked', async () => {
    fake.serviceEnv.mockImplementation(() => { throw new Error('channels: missing settings'); });
    const result = await checkCase(IDLE, form({ ref: 'ACC/2026/000001', pin: '123456' }));
    expect(result).toEqual({ state: 'unavailable' });
    expect(fake.limiter.isLocked).not.toHaveBeenCalled();
    expect(fake.limiter.recordFailure).not.toHaveBeenCalled();
    expect(fake.checkPin).not.toHaveBeenCalled();
  });

  it('(b) a Kiswahili case gets the status and next step in Kiswahili, not in the page language', async () => {
    fake.getCase.mockResolvedValue({ status: 'received', language: 'sw' });
    const result = await checkCase(IDLE, form({ ref: 'ACC/2026/000001', pin: '123456' }));
    expect(result).toEqual({
      state: 'found',
      status: t('sw', 'channel.status.received'),
      next: t('sw', 'track.next.wait'),
    });
    expect(t('sw', 'channel.status.received')).not.toBe(t('en', 'channel.status.received'));
  });

  it('(b) an English case gets English words', async () => {
    const result = await checkCase(IDLE, form({ ref: 'ACC/2026/000001', pin: '123456' }));
    expect(result).toEqual({
      state: 'found',
      status: t('en', 'channel.status.received'),
      next: t('en', 'track.next.wait'),
    });
  });

  it('(c) a refused check is passed through as refused, with no status', async () => {
    fake.checkPin.mockResolvedValue(null);
    expect(await checkCase(IDLE, form({ ref: 'ACC/2026/000001', pin: '123456' }))).toEqual({ state: 'refused' });
  });

  it('(c) a locked case is refused even with the right PIN', async () => {
    fake.limiter.isLocked.mockReturnValue(true);
    expect(await checkCase(IDLE, form({ ref: 'ACC/2026/000001', pin: '123456' }))).toEqual({ state: 'refused' });
  });

  it('(c) a database failure is passed through as unavailable', async () => {
    fake.checkPin.mockRejectedValue(new Error('network'));
    expect(await checkCase(IDLE, form({ ref: 'ACC/2026/000001', pin: '123456' }))).toEqual({ state: 'unavailable' });
  });

  it('(d) a file in place of the reference, or no PIN at all, is treated as empty and refused', async () => {
    const file = new File(['ACC/2026/000001'], 'ref.txt');
    expect(await checkCase(IDLE, form({ ref: file, pin: '123456' }))).toEqual({ state: 'refused' });
    expect(await checkCase(IDLE, form({ ref: 'ACC/2026/000001', pin: null }))).toEqual({ state: 'refused' });
    // The check still runs with the fixed dummy reference (and the dummy PIN when no PIN was given), so the timing
    // does not say which part was missing.
    expect(fake.checkPin).toHaveBeenCalledWith('ACC/0000/000000', '123456');
    expect(fake.checkPin).toHaveBeenCalledWith('ACC/2026/000001', '000000');
  });
});
