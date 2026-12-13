import type { Metadata } from "next";
import { StaffHome } from "@/components/staff-pages";
import { requireStaff } from "@/lib/staff/require";
import { landingForResult } from "@/lib/staff/landing";
import { redirect } from "next/navigation";
import { t } from "@/lib/i18n";

// Reads the staff session at request time: a blocking route, never prerendered.
export const instant = false;

export const metadata: Metadata = {
  title: t("sw", "staff.home.title"),
  robots: { index: false, follow: false },
};

export default async function Home() {
  const result = await requireStaff("sw", "/sw/staff");
  const landing = landingForResult(result, "sw");
  if (landing) redirect(landing);
  return <StaffHome lang="sw" result={result} />;
}
