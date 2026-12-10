import type { Metadata } from "next";

import { loadBacklog } from "@/lib/dashboard/backlog";
import { officerRest } from "@/lib/officer/server";
import { requireStaff } from "@/lib/staff/require";
import { DashboardForbidden, DashboardPage } from "@/components/dashboard-page";
import { DASHBOARD_ROLES } from "../../../../(en)/staff/dashboard/roles";
import { t } from "@/lib/i18n";

export const instant = false;

export const metadata: Metadata = {
  title: t("sw", "dashboard.title"),
  robots: { index: false, follow: false },
};

export default async function DashboardSw() {
  const staff = await requireStaff("sw", "/sw/staff/dashboard", DASHBOARD_ROLES);
  if (staff.status === "forbidden") return <DashboardForbidden lang="sw" />;
  const rows = await loadBacklog(await officerRest());
  return <DashboardPage lang="sw" rows={rows} csvHref="/staff/dashboard/export.csv" staffRole={staff.role} />;
}
