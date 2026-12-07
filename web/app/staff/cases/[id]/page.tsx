import type { Metadata } from "next";
import { CasePage, Forbidden } from "@/components/officer-pages";
import { loadCase } from "@/lib/officer/data";
import { officerRest, OFFICER_ROLES } from "@/lib/officer/server";
import { requireStaff } from "@/lib/staff/require";
import { notFound } from "next/navigation";
import { decideApproval, decideReview, decideRoute } from "./actions";
import { t } from "@/lib/i18n";
import { isDemoMode } from "@/lib/timers/demo-clock";
import { clockStatusOf } from "@/lib/officer/clock";
import { skipClock } from "@/app/staff/clock-actions";

// Reads the staff session at request time: a blocking route, never prerendered.
export const instant = false;

export const metadata: Metadata = {
  title: t("en", "officer.case.audit"),
  robots: { index: false, follow: false },
};

export default async function CaseRoute({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ done?: string; error?: string; clock?: string }> }) {
  const { id } = await params;
  const query = await searchParams;
  const staff = await requireStaff("en", `/staff/cases/${id}`, OFFICER_ROLES);
  if (staff.status === "forbidden") return <Forbidden lang="en" />;
  let view = null;
  try {
    view = await loadCase(await officerRest(), id);
  } catch {
    view = null;
  }
  if (!view) notFound();
  const clock = { show: isDemoMode(), back: `/staff/cases/${id}`, status: clockStatusOf(query.clock), action: skipClock };
  return <CasePage lang="en" view={view} done={query.done === "1"} error={query.error ?? null} routeAction={decideRoute} reviewAction={decideReview} approveAction={decideApproval} clock={clock} />;
}
