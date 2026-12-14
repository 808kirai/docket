'use server';
// The officer starts the money review on a case the advocate has answered: advocate_responded -> ledger_review.
// The status is read from the database with the officer's own session, never taken from the form. The move goes
// through transition_case (0004) with no route, as the officer, so the database checks it again. A refusal goes back
// to the page with a code; the database's own message is never shown.
import { redirect } from 'next/navigation';
import { base } from '../../../../../lib/officer/paths';
import { officerRest, OFFICER_ROLES } from '../../../../../lib/officer/server';
import { requireStaff } from '../../../../../lib/staff/require';
import { failureCause } from '../../../../../lib/failure-cause';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === 'string' ? value : '';
}

export async function startMoneyReview(formData: FormData): Promise<void> {
  const lang = field(formData, 'lang') === 'sw' ? 'sw' : 'en';
  const caseId = field(formData, 'caseId');
  const path = `${base(lang)}/cases/${caseId}`;
  const failed = `${path}?error=start_review`;
  // Every way this can fail writes one line starting "start review action failed:", with codes only: never the case
  // id, a name or a value.
  const staff = await requireStaff(lang, path, OFFICER_ROLES);
  if (staff.status !== 'ok') {
    console.error(`start review action failed: staff ${staff.status}`);
    redirect(failed);
  }
  if (!UUID.test(caseId)) {
    console.error('start review action failed: no case');
    redirect(failed);
  }
  let started = false;
  try {
    const rest = await officerRest();
    const [row] = await rest.select('cases', `select=status&id=eq.${caseId}&limit=1`);
    if (!row) {
      console.error('start review action failed: no case');
    } else if (row.status !== 'advocate_responded') {
      console.error('start review action failed: wrong status');
    } else {
      await rest.rpc('transition_case', { p_case_id: caseId, p_to: 'ledger_review' });
      started = true;
    }
  } catch (error) {
    console.error(`start review action failed: ${failureCause(error)}`);
    started = false;
  }
  redirect(started ? `${path}?done=1` : failed);
}
