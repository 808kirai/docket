import type { Metadata } from "next";

import { loadBacklog } from "@/lib/dashboard/backlog";
import { officerRest } from "@/lib/officer/server";
import { requireStaff } from "@/lib/staff/require";
import { DashboardForbidden, DashboardPage } from "@/components/dashboard-page";
import { DASHBOARD_ROLES } from "./roles";
import { t } from "@/lib/i18n";

// Reads the staff session at request time: a blocking route, never prerendered.
export const instant = false;

export const metadata: Metadata = {
  title: t("en", "dashboard.title"),
  robots: { index: false, follow: false },
};

export default async function Dashboard() {
  const staff = await requireStaff("en", "/staff/dashboard", DASHBOARD_ROLES);
  if (staff.status === "forbidden") return <DashboardForbidden lang="en" />;
  const rows = await loadBacklog(await officerRest());
  return <DashboardPage lang="en" rows={rows} csvHref="/staff/dashboard/export.csv" staffRole={staff.role} />;
}
