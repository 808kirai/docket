import type { Metadata } from "next";
import { Forbidden, QueuePage } from "@/components/officer-pages";
import { listQueue } from "@/lib/officer/data";
import { officerRest, OFFICER_ROLES } from "@/lib/officer/server";
import { requireStaff } from "@/lib/staff/require";
import { t } from "@/lib/i18n";
import { isDemoMode } from "@/lib/timers/demo-clock";
import { clockStatusOf } from "@/lib/officer/clock";
import { skipClock } from "@/app/(en)/staff/clock-actions";
import { queueSearchView } from "@/lib/officer/queue-search";

// Reads the staff session at request time: a blocking route, never prerendered.
export const instant = false;

export const metadata: Metadata = {
  title: t("sw", "officer.queue.title"),
  robots: { index: false, follow: false },
};

export default async function Queue({ searchParams }: { searchParams: Promise<{ clock?: string; q?: string }> }) {
  const query = await searchParams;
  const staff = await requireStaff("sw", "/sw/staff/queue", OFFICER_ROLES);
  if (staff.status === "forbidden") return <Forbidden lang="sw" />;
  const view = queueSearchView(await listQueue(await officerRest()), query.q);
  const clock = { show: isDemoMode(), back: "/sw/staff/queue", status: clockStatusOf(query.clock), action: skipClock };
  return <QueuePage lang="sw" rows={view.rows} clock={clock} staffRole={staff.role} search={view.search} />;
}
