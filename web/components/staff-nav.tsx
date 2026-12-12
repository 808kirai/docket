// The staff links on a staff page: the case queue for officers, the dashboard for senior officers and the
// Commissioner. Shows nothing for a role with neither. The role is the one the page checked, never a form field.
import Link from "next/link";
import { t, type Lang } from "../lib/i18n";
import { DASHBOARD_ROLES } from "../app/(en)/staff/dashboard/roles";
import { signOut } from "../app/(en)/staff/actions";
import { STAFF_LOGIN_ROLES } from "../lib/staff/guard";

const QUEUE_FOR: Record<Lang, string> = { en: "/staff/queue", sw: "/sw/staff/queue" };
const DASHBOARD_FOR: Record<Lang, string> = { en: "/staff/dashboard", sw: "/sw/staff/dashboard" };
const QUEUE_ROLES: readonly string[] = ["officer", "senior_officer"];

export function StaffNav({ lang, role }: { lang: Lang; role: string | null }) {
  const showQueue = role !== null && QUEUE_ROLES.includes(role);
  const showDashboard = role !== null && (DASHBOARD_ROLES as readonly string[]).includes(role);
  const showSignOut = role !== null && (STAFF_LOGIN_ROLES as readonly string[]).includes(role);
  if (!showQueue && !showDashboard && !showSignOut) return null;
  const link = "underline-offset-4 hover:underline focus-visible:outline-cyan";
  return (
    <nav aria-label={t(lang, "staff.nav.label")} className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
      {showQueue ? <Link href={QUEUE_FOR[lang]} className={link}>{t(lang, "staff.nav.queue")}</Link> : null}
      {showDashboard ? <Link href={DASHBOARD_FOR[lang]} className={link}>{t(lang, "staff.nav.dashboard")}</Link> : null}
      {showSignOut ? (
        <form action={signOut}>
          <input type="hidden" name="lang" value={lang} />
          <button type="submit" className={link}>{t(lang, "staff.signOut")}</button>
        </form>
      ) : null}
    </nav>
  );
}

const CASE_QUEUE_FOR: Record<Lang, string> = { en: "/staff/queue", sw: "/sw/staff/queue" };

/** The top row of a case page: Back to the queue (in the page language), and the staff links for the role. */
export function CaseTopRow({ lang, staffRole }: { lang: Lang; staffRole: string | null }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-sm">
      <Link href={CASE_QUEUE_FOR[lang]} className="underline-offset-4 hover:underline focus-visible:outline-cyan">
        {t(lang, "officer.case.backToQueue")}
      </Link>
      <StaffNav lang={lang} role={staffRole} />
    </div>
  );
}
