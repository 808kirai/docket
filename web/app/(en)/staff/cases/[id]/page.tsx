import type { Metadata } from "next";
import { CasePage, Forbidden } from "@/components/officer-pages";
import { loadCase } from "@/lib/officer/data";
import { loadEvidence, type EvidenceView } from "@/lib/officer/evidence";
import { EvidencePanel } from "@/components/officer-evidence";
import { VerificationPanel } from "@/components/officer-verification";
import { verificationTargetOrNull, lookupRegister, type VerificationTarget } from "@/lib/officer/verify";
import { decideVerification } from "./verification-action";
import type { RegisterLookup } from "@/lib/verification/types";
import { officerRest, OFFICER_ROLES } from "@/lib/officer/server";
import { aiStateOf } from "@/lib/officer/ai-state";
import { requireStaff } from "@/lib/staff/require";
import { notFound } from "next/navigation";
import { after } from "next/server";
import { warmDocsvc } from "@/lib/docsvc/warm";
import { uploadStatement } from "./upload-actions";
import { uploadErrorOf } from "@/lib/officer/upload";
import { storedStatement } from "@/lib/officer/upload-state";
import { decideApproval, decideDraft, decideIssue, decideReview, decideRoute, requestSuggestion } from "./actions";
import { t } from "@/lib/i18n";
import { isDemoMode } from "@/lib/timers/demo-clock";
import { clockStatusOf } from "@/lib/officer/clock";
import { skipClock } from "@/app/(en)/staff/clock-actions";
import { confirmPayment } from "./confirm-payment";
import { loadEffectiveNow, loadSettlementRows, settleStatusOf, trackerFor } from "@/lib/ihadr/tracker";
import { OfficerSettlementTracker } from "@/components/officer-settlement-tracker";
import { OfficerSettlementSetup } from "@/components/officer-settlement-setup";
import { saveSettlement } from "@/app/(en)/staff/cases/[id]/settlement-actions";
import { saveReview } from "./review-actions";
import { latestStatementReview } from "@/lib/officer/evidence";
import { reviewStatusOf } from "@/lib/officer/statement-review";
import { loadMoneyTrail } from "@/lib/officer/money";
import { makeReplyLink } from "@/app/(en)/staff/cases/[id]/reply-link-action";
import { OfficerReplyLink } from "@/components/officer-reply-link";
import { startMoneyReview } from "./start-review-action";

// Reads the staff session at request time: a blocking route, never prerendered.
export const instant = false;

export const metadata: Metadata = {
  title: t("en", "officer.case.audit"),
  robots: { index: false, follow: false },
};

export default async function CaseRoute({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ done?: string; error?: string; ai?: string; review?: string; saved?: string; settle?: string; settlement?: string; row?: string; upload?: string; clock?: string; draft?: string; issued?: string; vq?: string; vadm?: string; verified?: string }> }) {
  const { id } = await params;
  const query = await searchParams;
  const staff = await requireStaff("en", `/staff/cases/${id}`, OFFICER_ROLES);
  if (staff.status === "forbidden") return <Forbidden lang="en" />;
  // Wake the document parser (it sleeps on Render's free plan) before the officer uploads. Not awaited: the call
  // starts now and after() keeps it alive past the response. It never rejects and is skipped without DOCSVC_URL.
  after(warmDocsvc());
  let view = null;
  let evidence: EvidenceView | null = null;
  let verification: VerificationTarget | null = null;
  let lookup: RegisterLookup | null = null;
  // Not found only when the case does not exist (or the officer cannot see it, which RLS shows as no row). A read
  // that fails is an error page, logged by name, not a missing case. A bad id is a missing case.
  const rest = await officerRest();
  try {
    view = await loadCase(rest, id);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
  }
  if (!view) notFound();
  // The evidence panel is optional: if it cannot be read, the case still shows.
  evidence = await loadEvidence(rest, id).catch(() => null);
  verification = await verificationTargetOrNull(rest, id);
  // A lookup runs only when the officer searched; it returns candidates and records nothing.
  if (query.vq) lookup = await lookupRegister({ name: query.vq, admissionNo: query.vadm || undefined }).catch(() => null);
  let stored = null;
  try {
    stored = await storedStatement(await officerRest(), id);
  } catch {
    stored = null;
  }
  let statement = null;
  try {
    statement = await latestStatementReview(await officerRest(), id);
  } catch {
    statement = null;
  }
  // The missed check uses the same clock as the database's reopen: the real time plus the demo offset, when it is on.
  const realNow = new Date();
  let settlementRows = null;
  let settlementNow = realNow.toISOString();
  try {
    const rest = await officerRest();
    settlementRows = await loadSettlementRows(rest, id);
    settlementNow = await loadEffectiveNow(rest, realNow);
  } catch {
    settlementRows = null;
  }
  // The slot shows the settlement form while the case is in IHADR (the agreement is not yet saved), and the tracker after.
  const settlement = view.status === "ihadr"
    ? <OfficerSettlementSetup lang="en" caseId={id} result={query.settlement ?? null} action={saveSettlement} />
    : <OfficerSettlementTracker lang="en" caseId={id} tracker={trackerFor(settlementRows, view.status, settlementNow)} status={settleStatusOf(query.settle)} action={confirmPayment} />;
  // The reply link is offered only while the case waits for the advocate's answer (the action checks it again).
  const replyLink = view.status === "awaiting_advocate" ? <OfficerReplyLink lang="en" caseId={id} action={makeReplyLink} /> : null;
  const clock = { show: isDemoMode(), back: `/staff/cases/${id}`, status: clockStatusOf(query.clock), action: skipClock };
  const upload = { stored, error: uploadErrorOf(query), action: uploadStatement };
  const review = { data: statement, status: reviewStatusOf(query), action: saveReview };
  let money = null;
  try {
    money = await loadMoneyTrail(await officerRest(), id);
  } catch {
    money = null;
  }
  const aiState = await aiStateOf(await officerRest(), id, query.ai);
    return <CasePage lang="en" staffRole={staff.role} view={view} done={query.done === "1"} error={query.error === "verify" ? null : query.error ?? null} routeAction={decideRoute} reviewAction={decideReview} approveAction={decideApproval} draftAction={decideDraft} issueAction={decideIssue} drafted={query.draft === "1"} capped={query.draft === "capped"} issued={query.issued === "1"} evidence={<>{evidence ? <EvidencePanel lang="en" view={evidence} /> : null}{verification ? <VerificationPanel lang="en" path={`/staff/cases/${id}`} target={verification} lookup={lookup} query={query.vq ? { name: query.vq, admissionNo: query.vadm ?? "" } : null} action={decideVerification} verified={query.verified === "1"} error={query.error === "verify"} /> : null}</>} clock={clock} suggestAction={requestSuggestion} aiState={aiState} upload={upload} review={review} settlement={settlement} replyLink={replyLink} money={money} startReviewAction={startMoneyReview} />;
}
