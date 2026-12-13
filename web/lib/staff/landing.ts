// Where a signed-in staff member lands: the page their role works on, not the menu. Pure, so the rule is tested directly.
import type { Lang } from '../i18n';
import type { GuardResult, StaffRole } from './guard';

const LANDING: Partial<Record<StaffRole, Record<Lang, string>>> = {
  officer: { en: '/staff/queue', sw: '/sw/staff/queue' },
  senior_officer: { en: '/staff/queue', sw: '/sw/staff/queue' },
  commissioner: { en: '/staff/dashboard', sw: '/sw/staff/dashboard' },
};

/** The page for a role, or null when the role has no working page yet (admin): the menu stays for them. */
export function landingFor(role: StaffRole, lang: Lang): string | null {
  return LANDING[role]?.[lang] ?? null;
}

/** The page to send a signed-in visitor to. Null when the page should show as it is (signed out, forbidden, or no page). */
export function landingForResult(result: GuardResult, lang: Lang): string | null {
  return result.status === 'ok' ? landingFor(result.role, lang) : null;
}
