import type { Metadata } from "next";
import { CasePage, Forbidden } from "@/components/officer-pages";
import { loadCase } from "@/lib/officer/data";
import { officerRest, OFFICER_ROLES } from "@/lib/officer/server";
import { requireStaff } from "@/lib/staff/require";
import { notFound } from "next/navigation";
import { decideApproval, decideReview, decideRoute } from "@/app/staff/cases/[id]/actions";
import { uploadStatement } from "@/app/staff/cases/[id]/upload-actions";
import { uploadStatusOf } from "@/lib/officer/upload";
import { saveReview } from "@/app/staff/cases/[id]/review-actions";
import { latestStatementReview } from "@/lib/officer/evidence";
import { reviewStatusOf } from "@/lib/officer/statement-review";
import { t } from "@/lib/i18n";

// Reads the staff session at request time: a blocking route, never prerendered.
export const instant = false;

export const metadata: Metadata = {
  title: t("sw", "officer.case.audit"),
  robots: { index: false, follow: false },
};

export default async function CaseRoute({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ done?: string; error?: string; upload?: string; flag?: string; rows?: string; skipped?: string; review?: string; saved?: string; row?: string }> }) {
  const { id } = await params;
  const query = await searchParams;
  const staff = await requireStaff("sw", `/sw/staff/cases/${id}`, OFFICER_ROLES);
  if (staff.status === "forbidden") return <Forbidden lang="sw" />;
  let view = null;
  try {
    view = await loadCase(await officerRest(), id);
  } catch {
    view = null;
  }
  if (!view) notFound();
  let statement = null;
  try {
    statement = await latestStatementReview(await officerRest(), id);
  } catch {
    statement = null;
  }
  const upload = { status: uploadStatusOf(query), action: uploadStatement };
  const review = { data: statement, status: reviewStatusOf(query), action: saveReview };
  return <CasePage lang="sw" view={view} done={query.done === "1"} error={query.error ?? null} routeAction={decideRoute} reviewAction={decideReview} approveAction={decideApproval} upload={upload} review={review} />;
}
