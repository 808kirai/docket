import type { Metadata } from "next";
import { StaffHome } from "@/components/staff-pages";
import { requireStaff } from "@/lib/staff/require";
import { t } from "@/lib/i18n";

export const metadata: Metadata = {
  title: t("sw", "staff.home.title"),
  robots: { index: false, follow: false },
};

export default async function Home() {
  const result = await requireStaff("sw", "/sw/staff");
  return <StaffHome lang="sw" result={result} />;
}
