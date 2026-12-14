// The pages that send a signed-in staff member to their page, and the pending state on the submit buttons. The
// helpers have their own tests; these pin that the four pages call them, and that the buttons are disabled while
// a form waits. Read as text, like the other wiring pins.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const REDIRECT = 'if (landing) redirect(landing);';

describe('the staff home redirects a signed-in officer to their page', () => {
  it('en: the staff home asks for the landing of its own result, in English, and redirects', () => {
    const page = read('../../app/(en)/staff/page.tsx');
    expect(page).toContain('landingForResult(result, "en")');
    expect(page).toContain(REDIRECT);
  });

  it('sw: the staff home asks for the landing in Kiswahili, not English, and redirects', () => {
    const page = read('../../app/(sw)/sw/staff/page.tsx');
    expect(page).toContain('landingForResult(result, "sw")');
    expect(page).not.toContain('landingForResult(result, "en")');
    expect(page).toContain(REDIRECT);
  });
});

describe('the sign-in page sends a signed-in staff member to their page', () => {
  it('en: the sign-in page asks for the landing in English and redirects', () => {
    const page = read('../../app/(en)/staff/sign-in/page.tsx');
    expect(page).toContain('landingIfSignedIn("en")');
    expect(page).toContain(REDIRECT);
  });

  it('sw: the sign-in page asks for the landing in Kiswahili, not English, and redirects', () => {
    const page = read('../../app/(sw)/sw/staff/sign-in/page.tsx');
    expect(page).toContain('landingIfSignedIn("sw")');
    expect(page).not.toContain('landingIfSignedIn("en")');
    expect(page).toContain(REDIRECT);
  });
});

describe('the pending submit button is disabled while its form waits', () => {
  it('both the native and the Button branch disable on the form status', () => {
    const component = read('../../components/pending-submit.tsx');
    expect(component.split('disabled={busy}').length - 1).toBe(2);
    expect(component).toContain('useFormStatus');
  });
});

describe('the pending labels exist in both languages, with the Kiswahili the user checked', () => {
  const en = JSON.parse(read('../i18n/en.json')) as Record<string, string>;
  const sw = JSON.parse(read('../i18n/sw.json')) as Record<string, string>;

  it('staff.signingIn and form.working are in English and Kiswahili', () => {
    expect(en['staff.signingIn']).toBe('Signing in…');
    expect(en['form.working']).toBe('Working…');
    expect(sw['staff.signingIn']).toBe('Unaingia…');
    expect(sw['form.working']).toBe('Inachakata…');
  });
});
