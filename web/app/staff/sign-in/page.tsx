import type { Metadata } from "next";
import { StaffSignIn } from "@/components/staff-pages";
import { safeNextPath } from "@/lib/staff/next-path";
import { t } from "@/lib/i18n";

export const metadata: Metadata = {
  title: t("en", "staff.signIn.title"),
  robots: { index: false, follow: false },
};

export default async function SignIn({ searchParams }: { searchParams: Promise<{ error?: string; next?: string }> }) {
  const query = await searchParams;
  const next = safeNextPath(query.next, "/staff");
  return <StaffSignIn lang="en" error={query.error ?? null} next={next} />;
}
