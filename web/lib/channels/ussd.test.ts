import { describe, expect, it } from 'vitest';
import { AttemptLimiter } from './attempts';
import { ussdReply, type UssdDeps } from './ussd';

const REF = 'ACC/2026/000001';
const PIN = '483920';
const CASE_ID = '11111111-2222-3333-4444-555555555555';

function deps(overrides: Partial<UssdDeps> = {}, now = () => 0): UssdDeps {
  return {
    checkPin: async (ref, pin) => (ref === REF && pin === PIN ? CASE_ID : null),
    getCase: async (id) => (id === CASE_ID ? { status: 'awaiting_advocate', language: 'en' } : null),
    limiter: new AttemptLimiter(3, 60_000, now),
    ...overrides,
  };
}

const PHONE = '+254700000000';

describe('the USSD check-my-case menu', () => {
  it('the first request shows the menu, and choice 1 asks for the reference', async () => {
    expect(await ussdReply('', PHONE, deps())).toMatch(/^CON Welcome to ACC\n1\. Check my case/);
    expect(await ussdReply('1', PHONE, deps())).toBe('CON Enter your file reference (ACC/YYYY/NNNNNN)');
    expect(await ussdReply('1*' + REF, PHONE, deps())).toBe('CON Enter your PIN');
  });

  it('a right reference and PIN show the status in the complainant language', async () => {
    expect(await ussdReply(`1*${REF}*${PIN}`, PHONE, deps())).toBe('END Case ACC/2026/000001: Waiting for the advocate response');
  });

  it('the status in Kiswahili when the case is in Kiswahili', async () => {
    const d = deps({ getCase: async () => ({ status: 'awaiting_advocate', language: 'sw' }) });
    expect(await ussdReply(`1*${REF}*${PIN}`, PHONE, d)).toBe('END Kesi ACC/2026/000001: Inasubiri jibu la wakili');
  });

  it('a wrong PIN, a wrong reference and a missing case get the same words', async () => {
    const wrongPin = await ussdReply(`1*${REF}*000000`, PHONE, deps());
    const wrongRef = await ussdReply(`1*ACC/2026/000009*${PIN}`, PHONE, deps());
    const missing = await ussdReply(`1*${REF}*${PIN}`, PHONE, deps({ getCase: async () => null }));
    const badShape = await ussdReply(`1*nonsense*${PIN}`, PHONE, deps());
    expect(wrongPin).toBe('END We could not find a case with those details.');
    expect(wrongRef).toBe(wrongPin);
    expect(missing).toBe(wrongPin);
    expect(badShape).toBe(wrongPin);
  });

  it('the reply never contains the PIN that was typed', async () => {
    const reply = await ussdReply(`1*${REF}*${PIN}`, PHONE, deps({ checkPin: async () => null }));
    expect(reply).not.toContain(PIN);
  });

  it('after the limit is reached, the check is refused without asking the database', async () => {
    let asked = 0;
    const d = deps({ checkPin: async () => { asked += 1; return null; } });
    for (let i = 0; i < 3; i++) await ussdReply(`1*${REF}*000000`, PHONE, d);
    const before = asked;
    expect(await ussdReply(`1*${REF}*${PIN}`, PHONE, d)).toBe('END Too many attempts. Please try again later.');
    expect(asked).toBe(before);
  });

  it('a phone that guesses many references is also locked, and the lock says nothing about the reference', async () => {
    const d = deps();
    for (let i = 0; i < 3; i++) await ussdReply(`1*ACC/2026/00000${i}*000000`, PHONE, d);
    expect(await ussdReply(`1*${REF}*${PIN}`, PHONE, d)).toBe('END Too many attempts. Please try again later.');
    expect(await ussdReply(`1*${REF}*${PIN}`, '+254711111111', d)).toBe('END Case ACC/2026/000001: Waiting for the advocate response');
  });

  it('the lock ends when the window has passed', async () => {
    let now = 0;
    const d = deps({}, () => now);
    for (let i = 0; i < 3; i++) await ussdReply(`1*${REF}*000000`, PHONE, d);
    now = 60_000;
    expect(await ussdReply(`1*${REF}*${PIN}`, PHONE, d)).toContain('Waiting for the advocate response');
  });

  it('anything else is refused as an invalid choice', async () => {
    expect(await ussdReply('2', PHONE, deps())).toBe('END Invalid choice.');
    expect(await ussdReply(`1*${REF}*${PIN}*9`, PHONE, deps())).toBe('END Invalid choice.');
  });
});

describe('the PIN limit holds under parallel requests and across the fields it counts', () => {
  it('N parallel wrong guesses at one reference reach the PIN check at most max times', async () => {
    let calls = 0;
    const d = deps({
      checkPin: async () => {
        calls += 1;
        await new Promise((resolve) => setTimeout(resolve, 5));
        return null;
      },
    });
    const replies = await Promise.all(Array.from({ length: 50 }, (_, i) => ussdReply(`1*${REF}*${String(i).padStart(6, '0')}`, PHONE, d)));
    expect(calls).toBeLessThanOrEqual(3);
    expect(replies.filter((r) => r === 'END Too many attempts. Please try again later.').length).toBeGreaterThan(0);
  });

  it('the reference counts across phones: three phones fail on one reference, and a fourth phone with the right PIN is locked', async () => {
    const d = deps();
    for (const phone of ['+254711000001', '+254711000002', '+254711000003']) {
      await ussdReply(`1*${REF}*000000`, phone, d);
    }
    expect(await ussdReply(`1*${REF}*${PIN}`, '+254711000004', d)).toBe('END Too many attempts. Please try again later.');
  });

  it('a malformed PIN gets the same words as a wrong PIN', async () => {
    const wrong = await ussdReply(`1*${REF}*000000`, PHONE, deps());
    expect(await ussdReply(`1*${REF}*12`, PHONE, deps())).toBe(wrong);
    expect(await ussdReply(`1*${REF}*abcdef`, PHONE, deps())).toBe(wrong);
  });

  it('a successful check gives its try back, so one right answer does not use up the allowance', async () => {
    const d = deps();
    await ussdReply(`1*${REF}*000000`, PHONE, d);
    await ussdReply(`1*${REF}*000000`, PHONE, d);
    expect(await ussdReply(`1*${REF}*${PIN}`, PHONE, d)).toContain('Waiting for the advocate response');
    expect(await ussdReply(`1*${REF}*${PIN}`, PHONE, d)).toContain('Waiting for the advocate response');
  });
});
