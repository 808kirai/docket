'use server';
// The officer confirms that an instalment was paid. The officer's own token makes the write: the database trigger
// (0012) sets confirmed_by to the signed-in officer, and refuses anyone else. A refusal goes back as a code; the
// database's text is never shown. A paid instalment is final, so the write only ever touches an unpaid one.
import { redirect } from 'next/navigation';
import { DatabaseRefusal } from '../../../../../lib/advocate-link/rest';
import { base } from '../../../../../lib/officer/paths';
import { officerRest, OFFICER_ROLES } from '../../../../../lib/officer/server';
import { requireStaff } from '../../../../../lib/staff/require';
import type { Lang } from '../../../../../lib/i18n';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The refusals the trigger can raise, as codes. Anything else is db_failed. */
const TRIGGER_CODES = ['payment_not_confirmed_by_officer', 'paid_instalment_is_final'] as const;

export type ConfirmCode = 'confirmed' | 'bad_request' | 'forbidden' | 'already_confirmed' | 'db_failed' | (typeof TRIGGER_CODES)[number];

function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === 'string' ? value : '';
}

export async function confirmPayment(formData: FormData): Promise<void> {
  const lang: Lang = field(formData, 'lang') === 'sw' ? 'sw' : 'en';
  const caseId = field(formData, 'caseId');
  const instalmentId = field(formData, 'instalmentId');
  const path = `${base(lang)}/cases/${caseId}`;
  const staff = await requireStaff(lang, path, OFFICER_ROLES);
  if (staff.status !== 'ok') redirect(`${path}?settle=forbidden`);
  if (!UUID.test(caseId) || !UUID.test(instalmentId)) redirect(`${path}?settle=bad_request`);
  const code = await confirm(caseId, instalmentId);
  redirect(`${path}?settle=${code}`);
}

/**
 * Confirms one unpaid instalment of this case. Returns the outcome as a code. Not exported: in a 'use server' file every
 * export is an action anyone can call, and this one has no staff or UUID check of its own (confirmPayment does both).
 */
async function confirm(caseId: string, instalmentId: string): Promise<ConfirmCode> {
  let rest;
  try {
    rest = await officerRest();
  } catch {
    return 'db_failed';
  }
  if (!rest.update) return 'db_failed';
  try {
    // The instalment must belong to a settlement of this case, so a form cannot confirm another case's payment.
    const [instalment] = await rest.select('instalments', `select=id,settlement_id&id=eq.${instalmentId}&limit=1`);
    const settlementId = instalment?.settlement_id;
    if (typeof settlementId !== 'string' || !UUID.test(settlementId)) return 'bad_request';
    const inCase = await rest.select('settlements', `select=id&id=eq.${settlementId}&case_id=eq.${caseId}&limit=1`);
    if (inCase.length === 0) return 'bad_request';
  } catch {
    return 'db_failed';
  }
  try {
    const saved = await rest.update('instalments', `id=eq.${instalmentId}&paid_at=is.null`, { paid_at: new Date().toISOString() });
    return saved.length === 0 ? 'already_confirmed' : 'confirmed';
  } catch (error) {
    if (error instanceof DatabaseRefusal && (TRIGGER_CODES as readonly string[]).includes(error.code)) {
      return error.code as ConfirmCode;
    }
    return 'db_failed';
  }
}
