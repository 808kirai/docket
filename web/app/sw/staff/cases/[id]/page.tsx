import type { Metadata } from "next";
import { CasePage, Forbidden } from "@/components/officer-pages";
import { loadCase } from "@/lib/officer/data";
import { loadEvidence, type EvidenceView } from "@/lib/officer/evidence";
import { EvidencePanel } from "@/components/officer-evidence";
import { officerRest, OFFICER_ROLES } from "@/lib/officer/server";
import { requireStaff } from "@/lib/staff/require";
import { notFound } from "next/navigation";
import { decideApproval, decideDraft, decideIssue, decideReview, decideRoute } from "@/app/staff/cases/[id]/actions";
import { t } from "@/lib/i18n";

// Reads the staff session at request time: a blocking route, never prerendered.
export const instant = false;

export const metadata: Metadata = {
  title: t("sw", "officer.case.audit"),
  robots: { index: false, follow: false },
};

export default async function CaseRoute({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ done?: string; error?: string; draft?: string; issued?: string }> }) {
  const { id } = await params;
  const query = await searchParams;
  const staff = await requireStaff("sw", `/sw/staff/cases/${id}`, OFFICER_ROLES);
  if (staff.status === "forbidden") return <Forbidden lang="sw" />;
  let view = null;
  let evidence: EvidenceView | null = null;
  try {
    const rest = await officerRest();
    view = await loadCase(rest, id);
    // The evidence panel is optional: if it cannot be read, the case still shows.
    if (view) evidence = await loadEvidence(rest, id).catch(() => null);
  } catch {
    view = null;
  }
  if (!view) notFound();
  return <CasePage lang="sw" view={view} done={query.done === "1"} error={query.error ?? null} routeAction={decideRoute} reviewAction={decideReview} approveAction={decideApproval} draftAction={decideDraft} issueAction={decideIssue} drafted={query.draft === "1"} capped={query.draft === "capped"} issued={query.issued === "1"} evidence={evidence ? <EvidencePanel lang="sw" view={evidence} /> : null} />;
}
