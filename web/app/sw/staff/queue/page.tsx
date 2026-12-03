import type { Metadata } from "next";
import { Forbidden, QueuePage } from "@/components/officer-pages";
import { listQueue } from "@/lib/officer/data";
import { officerRest, OFFICER_ROLES } from "@/lib/officer/server";
import { requireStaff } from "@/lib/staff/require";
import { t } from "@/lib/i18n";

// Reads the staff session at request time: a blocking route, never prerendered.
export const instant = false;

export const metadata: Metadata = {
  title: t("sw", "officer.queue.title"),
  robots: { index: false, follow: false },
};

export default async function Queue() {
  const staff = await requireStaff("sw", "/sw/staff/queue", OFFICER_ROLES);
  if (staff.status === "forbidden") return <Forbidden lang="sw" />;
  const rows = await listQueue(await officerRest());
  return <QueuePage lang="sw" rows={rows} />;
}
