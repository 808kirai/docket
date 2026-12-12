// The language a case is shown and messaged in: Sheng is shown in Kiswahili on every channel. A display choice, not a
// legal rule, so it lives here and not in the rules.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { displayLanguage, getCaseRpc } from './db';

describe('displayLanguage', () => {
  it('shows Kiswahili as Kiswahili, and English as English', () => {
    expect(displayLanguage('sw')).toBe('sw');
    expect(displayLanguage('en')).toBe('en');
  });

  it('shows Sheng in Kiswahili', () => {
    expect(displayLanguage('sheng')).toBe('sw');
  });

  it('shows any other value in English', () => {
    expect(displayLanguage('')).toBe('en');
    expect(displayLanguage('fr')).toBe('en');
  });
});

describe('getCaseRpc: the language a case is read in', () => {
  const CASE_ID = '22222222-2222-4222-8222-222222222222';
  const env = { url: 'https://db.example.test', key: 'service-key-value' };

  afterEach(() => vi.unstubAllGlobals());

  /** A stub database that answers the case row with the given language, as PostgREST does. */
  function stubCaseRow(language: string) {
    vi.stubGlobal('fetch', vi.fn(async () =>
      new Response(JSON.stringify([{ status: 'awaiting_advocate', language }]), { status: 200 })));
  }

  it('a Sheng case comes back as Kiswahili, so the tracker, USSD and SMS use Kiswahili', async () => {
    stubCaseRow('sheng');
    expect(await getCaseRpc(env)(CASE_ID)).toEqual({ status: 'awaiting_advocate', language: 'sw' });
  });

  it('a Kiswahili case comes back as Kiswahili, and an English case as English', async () => {
    stubCaseRow('sw');
    expect(await getCaseRpc(env)(CASE_ID)).toEqual({ status: 'awaiting_advocate', language: 'sw' });
    stubCaseRow('en');
    expect(await getCaseRpc(env)(CASE_ID)).toEqual({ status: 'awaiting_advocate', language: 'en' });
  });
});
