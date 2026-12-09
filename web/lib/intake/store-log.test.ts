// A save that fails is logged with its cause only: the HTTP status and the database error code. The database's own
// message and details can repeat what the person typed, so they never reach the log.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SavedRow } from './save-record';
import { saveRecord } from './store';

const ROW = {
  name: 'Synthetic Complainant', phone: null, county: null, language: 'en', actingForOther: false,
  idEncrypted: null, respondentName: null, form: {},
} as unknown as SavedRow;
const ENV = { NEXT_PUBLIC_SUPABASE_URL: 'https://project.example.test', SUPABASE_SERVICE_ROLE_KEY: 'test-service-key' };

afterEach(() => vi.restoreAllMocks());

function logged(): string {
  return vi.mocked(console.error).mock.calls.map((args) => args.join(' ')).join('\n');
}

describe('a failed save is logged with its cause only', () => {
  it('names the HTTP status and the database error code, and not the message or the details', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const reply = new Response(JSON.stringify({ code: '22P02', message: 'bad value Synthetic-Secret', details: 'Synthetic-Detail' }), { status: 400 });
    const result = await saveRecord(ROW, ENV, (async () => reply) as unknown as typeof fetch);
    expect(result).toEqual({ ok: false, why: 'unavailable' });
    expect(logged()).toContain('HTTP 400');
    expect(logged()).toContain('22P02');
    expect(logged()).not.toContain('Synthetic-Secret');
    expect(logged()).not.toContain('Synthetic-Detail');
  });

  it('a reply that is not JSON is logged with the status only', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await saveRecord(ROW, ENV, (async () => new Response('<html>upstream</html>', { status: 500 })) as unknown as typeof fetch);
    expect(logged()).toContain('HTTP 500');
    expect(logged()).not.toContain('upstream');
  });

  it('a network failure is logged by the kind of error, not its message', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await saveRecord(ROW, ENV, (async () => { throw new TypeError('connect to Synthetic-Host failed'); }) as unknown as typeof fetch);
    expect(logged()).toContain('TypeError');
    expect(logged()).not.toContain('Synthetic-Host');
  });

  it('a missing server setting is named by its variable, never by its value', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await saveRecord(ROW, {}, (async () => new Response('{}')) as unknown as typeof fetch);
    expect(logged()).toContain('SUPABASE_SERVICE_ROLE_KEY');
  });
});

describe('a failed save, more cases', () => {
  it('a reply whose code is free text is not logged at all: only the HTTP status is', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const reply = new Response(JSON.stringify({ code: 'Synthetic-Secret words in a code' }), { status: 400 });
    await saveRecord(ROW, ENV, (async () => reply) as unknown as typeof fetch);
    expect(logged()).toContain('HTTP 400');
    expect(logged()).not.toContain('Synthetic-Secret');
    expect(logged()).not.toContain('; code');
  });

  it('a successful reply without a file reference is logged and refused', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const reply = new Response(JSON.stringify({ case_id: '22222222-2222-4222-8222-222222222222' }), { status: 200 });
    const result = await saveRecord(ROW, ENV, (async () => reply) as unknown as typeof fetch);
    expect(result).toEqual({ ok: false, why: 'unavailable' });
    expect(logged()).toContain('without a file reference');
    expect(logged()).not.toContain('22222222');
  });
});
