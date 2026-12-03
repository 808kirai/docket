import type { Metadata } from "next";
import { StaffHome } from "@/components/staff-pages";
import { requireStaff } from "@/lib/staff/require";
import { t } from "@/lib/i18n";

// Reads the staff session at request time: a blocking route, never prerendered.
export const instant = false;

export const metadata: Metadata = {
  title: t("en", "staff.home.title"),
  robots: { index: false, follow: false },
};

export default async function Home() {
  const result = await requireStaff("en", "/staff");
  return <StaffHome lang="en" result={result} />;
}
