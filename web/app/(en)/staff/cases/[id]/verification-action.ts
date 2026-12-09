'use server';
// The officer confirms an advocate's verification on the case page. The plan is worked out again on the
// server from the stored advocate and the register; the form's candidates are never trusted. The advocate's
// result is written by confirm_advocate_verification (0017), which refuses anyone but a signed-in officer.
// A refusal goes back with a code only; the database's text is never shown.
import { redirect } from 'next/navigation';
import { loadVerificationTarget, parseChoice, planVerification } from '../../../../../lib/officer/verify';
import { officerRest, OFFICER_ROLES } from '../../../../../lib/officer/server';
import { requireStaff } from '../../../../../lib/staff/require';
import { base } from '../../../../../lib/officer/paths';

function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === 'string' ? value : '';
}

export async function decideVerification(formData: FormData): Promise<void> {
  const lang = field(formData, 'lang') === 'sw' ? 'sw' : 'en';
  const caseId = field(formData, 'caseId');
  const path = `${base(lang)}/cases/${caseId}`;
  const staff = await requireStaff(lang, path, OFFICER_ROLES);
  if (staff.status !== 'ok') redirect(`${path}?error=verify`);
  let recorded = false;
  try {
    const rest = await officerRest();
    const target = await loadVerificationTarget(rest, caseId);
    const plan = await planVerification({ target, choice: parseChoice(field(formData, 'choice')), officerId: staff.userId });
    if (plan.ok) {
      // One call: the advocate result and the record are written in one transaction (0017), or neither is.
      const p = plan.plan;
      await rest.rpc("confirm_advocate_verification", {
        p_case_id: p.caseId,
        p_advocate_id: p.advocateId,
        p_on_roll: p.onRoll,
        p_practising_status: p.practisingStatus,
        p_verification_source: p.verificationSource,
        p_query: p.query,
        p_adapter: p.adapter,
        p_result: p.result,
        p_raw_snapshot: p.rawSnapshot,
      });
      recorded = true;
    }
  } catch {
    recorded = false;
  }
  redirect(recorded ? `${path}?verified=1` : `${path}?error=verify`);
}
