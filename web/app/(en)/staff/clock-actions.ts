'use server';
// The demo clock's control on the officer screens. It moves the clock only when DEMO_MODE=true, and only for a
// signed-in officer: the move runs with the officer's own token, so the database checks the role again
// (skip_demo_clock refuses anyone else and writes every skip to the audit log). A refusal goes back to the page
// with a code; the database's own message is never shown.
import { redirect } from 'next/navigation';
import { officerRest, OFFICER_ROLES } from '../../../lib/officer/server';
import { requireStaff } from '../../../lib/staff/require';
import { isDemoMode, skipDemoClock } from '../../../lib/timers';
import { TimerError } from '../../../lib/timers/types';
import { runTimerJob } from '../../../lib/timers/job';
import { serviceTimerDb } from '../../../lib/timers/service-db';
import { timersAfterSkip } from '../../../lib/timers/after-skip';
import type { Lang } from '../../../lib/i18n';
import { DatabaseRefusal } from '../../../lib/advocate-link/rest';
import { failureCause } from '../../../lib/failure-cause';

function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === 'string' ? value : '';
}

/** The page to come back to: a staff page on this site, never anything else a form field names. */
function backPath(lang: Lang, value: string): string {
  const ok = /^\/(sw\/)?staff\/[A-Za-z0-9/_-]*$/.test(value) && !value.includes('//');
  if (ok) return value;
  return lang === 'sw' ? '/sw/staff/queue' : '/staff/queue';
}

export async function skipClock(formData: FormData): Promise<void> {
  const lang: Lang = field(formData, 'lang') === 'sw' ? 'sw' : 'en';
  const back = backPath(lang, field(formData, 'back'));
  const staff = await requireStaff(lang, back, OFFICER_ROLES);
  if (staff.status !== 'ok') {
    console.error(`clock action failed: staff ${staff.status}`);
    redirect(`${back}?clock=error`);
  }

  const demoMode = isDemoMode();
  // Number('') and Number('1.5') are not accepted: skipDemoClock refuses anything that is not a whole day count.
  const days = Number(field(formData, 'days'));
  let status: 'done' | 'off' | 'days' | 'error' | 'timers_failed' = 'done';
  try {
    const rest = await officerRest();
    await skipDemoClock({
      days,
      demoMode,
      skip: async (count) => {
        const value = await rest.rpc('skip_demo_clock', { p_days: count });
        if (typeof value !== 'number') throw new TimerError('timer_db_failed');
        return value;
      },
    });
  } catch (error) {
    // The database's clock is off ('demo_clock_disabled') reads the same as DEMO_MODE being off on the page.
    const code = error instanceof TimerError || error instanceof DatabaseRefusal ? error.code : null;
    if (code === 'demo_mode_off' || code === 'demo_clock_disabled') status = 'off';
    else if (code === 'demo_clock_days') status = 'days';
    else status = 'error';
    // One line for every move that was not made, with the kind and code only: no id, value or database text.
    console.error(`clock action failed: ${failureCause(error)}`);
  }
  // In demo mode, a skip that counted also runs the timer job once, so its effects show now. The move still counts.
  if (status === 'done') {
    const run = async () => {
      try {
        return await runTimerJob(serviceTimerDb(process.env));
      } catch (error) {
        console.error(`clock action failed: moved, but the timer job did not run: ${failureCause(error)}`);
        throw error;
      }
    };
    const failed = await timersAfterSkip({ demoMode, skipped: true, run });
    if (failed) status = failed;
  }
  redirect(`${back}?clock=${status}`);
}
