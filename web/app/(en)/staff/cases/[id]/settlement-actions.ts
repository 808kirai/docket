'use server';
// The officer's "Settlement agreed" form on a case in ihadr. The officer enters every amount; nothing here suggests one.
// The officer is checked first, then the case's status as the database holds it, then the plan, then the save (as the
// officer, so row-level security applies). A refusal goes back to the page with a code; the database's text is never shown.
import { redirect } from 'next/navigation';
import { base } from '../../../../../lib/officer/paths';
import { loadCase } from '../../../../../lib/officer/data';
import { officerRest, OFFICER_ROLES } from '../../../../../lib/officer/server';
import { requireStaff } from '../../../../../lib/staff/require';
import { planSettlement, type InstalmentInput } from '../../../../../lib/ihadr/settlement-plan';
import { saveSettlementAndMove } from '../../../../../lib/ihadr/settlement-save';

function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === 'string' ? value : '';
}

function fields(formData: FormData, name: string): string[] {
  return formData.getAll(name).map((value) => (typeof value === 'string' ? value : ''));
}

function langOf(formData: FormData): 'en' | 'sw' {
  return field(formData, 'lang') === 'sw' ? 'sw' : 'en';
}

export async function saveSettlement(formData: FormData): Promise<void> {
  const lang = langOf(formData);
  const caseId = field(formData, 'caseId');
  const path = `${base(lang)}/cases/${caseId}`;
  const staff = await requireStaff(lang, path, OFFICER_ROLES);
  if (staff.status !== 'ok') redirect(`${path}?error=1`);

  const amounts = fields(formData, 'amount');
  const dates = fields(formData, 'lastDay');
  const instalments: InstalmentInput[] = amounts.map((amountText, i) => ({ amountText, lastDay: dates[i] ?? '' }));
  const plan = planSettlement({ terms: field(formData, 'terms'), instalments });
  if (!plan.ok) redirect(`${path}?settlement=${encodeURIComponent(plan.errors[0] ?? 'bad_amount')}`);

  let code = 'save_failed';
  try {
    const rest = await officerRest();
    const view = await loadCase(rest, caseId);
    if (!view || view.status !== 'ihadr') {
      code = 'not_ihadr';
    } else {
      const outcome = await saveSettlementAndMove(rest, { caseId, plan, now: new Date().toISOString() });
      code = outcome.ok ? 'saved' : outcome.code;
    }
  } catch {
    code = 'save_failed';
  }
  redirect(code === 'saved' ? `${path}?settlement=saved` : `${path}?settlement=${code}`);
}
