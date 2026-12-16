import Link from "next/link";
import { PendingSubmit } from "./pending-submit";
import type { ReactNode } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { CaseTopRow, StaffNav } from "@/components/staff-nav";
import { t, type Lang, type MessageKey } from "@/lib/i18n";
import type { QueueRow } from "@/lib/officer/queue";
import type { CaseView } from "@/lib/officer/data";
import type { AiState } from "@/lib/officer/ai-state";
import { auditLines } from "@/lib/officer/audit";
import { servedAfterDays, DISPUTED_ROUTING_OPTIONS } from "@/lib/officer/nudges";
import { DEFAULT_ADVOCATE_RESPONSE_DAYS, ROUTES } from "@/lib/rules/constants";
import { APP_SETTINGS } from "@/lib/config/app-settings";
import { canChooseRoute, latestVisible, readableRoute } from "@/lib/officer/suggestions";
import { suggestionDetail } from "@/lib/officer/suggestion-detail";
import { SuggestionDetailView } from "@/components/suggestion-detail";
import type { RespondentType } from "@/lib/rules/types";
import { screeningView } from "@/lib/screening/view";
import { CostsSuitFlag } from "@/components/screening-r23";
import { DRAFT_KINDS, ORDER_KINDS, type DraftKind } from "@/lib/drafts/templates";
import { base } from "@/lib/officer/paths";
import { SEARCH_MAX, type QueueSearchView } from "@/lib/officer/queue-search";
import { UnreadableLine } from "@/components/officer-unreadable";
import { StartMoneyReview } from "@/components/officer-start-review";
import { bodyForStatus } from "@/lib/drafts/marker";
import { formatNairobiDate, formatNairobiDateTime } from "@/lib/format/nairobi";
import { formatKes } from "@/lib/drafts/money";
import { auditEntityKey, deadlineKindKey, deadlineStatusKey, draftStatusKey, routeKey, statusKey } from "@/lib/officer/labels";
import { EvidenceUpload } from "@/components/evidence-upload";
import type { UploadCode } from "@/lib/officer/upload";
import type { StoredStatement } from "@/lib/officer/upload-state";
import { ClockControl } from "@/components/clock-control";
import type { ClockStatus } from "@/lib/officer/clock";
import { StatementReviewTable } from "@/components/statement-review";
import { MoneyTrail } from "@/components/money-trail";
import type { LedgerSummary } from "@/lib/ledger/types";
import type { StatementReview } from "@/lib/officer/evidence";
import type { ReviewStatus } from "@/lib/officer/statement-review";
/** Route-form refusals (R03): shown under the working-days field, not in the line at the top of the page. */
const ROUTE_FORM_ERRORS: readonly string[] = ["working_days", "answer_open"];
const k = (lang: Lang, key: string, vars?: Record<string, string>) => {
  let text = t(lang, key as MessageKey);
  for (const [name, value] of Object.entries(vars ?? {})) text = text.replace(`{${name}}`, value);
  return text;
};

/** The demo clock control's inputs on an officer page. Absent on a page that does not show it. */
export type ClockSlot = {
  show: boolean;
  back: string;
  status: ClockStatus | null;
  action: (formData: FormData) => Promise<void>;
};

/** The search box on the queue: a plain form, so it works without script. Only the reference is searched. */
function QueueSearchForm({ lang, search }: { lang: Lang; search: QueueSearchView<QueueRow>["search"] }) {
  return (
    <div className="mt-8">
      <form method="get" role="search" className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-2 font-medium">
          {k(lang, "officer.queue.search.label")}
          <input name="q" type="search" defaultValue={search.value} maxLength={SEARCH_MAX} autoComplete="off" className="h-11 w-72 max-w-full rounded-md border border-input bg-background px-3 text-base" />
        </label>
        <button type="submit" className={buttonVariants({ variant: "outline" })}>{k(lang, "officer.queue.search.button")}</button>
        {search.value ? <Link href={`${base(lang)}/queue`} className="text-sm underline underline-offset-4">{k(lang, "officer.queue.search.clear")}</Link> : null}
      </form>
      {search.state === "invalid" ? <p className="mt-3 text-sm">{k(lang, "officer.queue.search.hint")}</p> : null}
    </div>
  );
}

export function QueuePage({ lang, rows, clock, staffRole = null, search }: { lang: Lang; rows: QueueRow[]; clock?: ClockSlot; staffRole?: string | null; search?: QueueSearchView<QueueRow>["search"] }) {
  return (
    <main lang={lang} className="page flex-1 pt-12 pb-24 md:pt-16">
      <div className="mb-8"><StaffNav lang={lang} role={staffRole} /></div>
      <h1 className="text-3xl leading-[1.1] font-semibold tracking-[-0.02em] text-balance md:text-4xl">{k(lang, "officer.queue.title")}</h1>
      {search ? <QueueSearchForm lang={lang} search={search} /> : null}
      {rows.length === 0 ? (
        <p className="mt-8">{search?.none ? k(lang, "officer.queue.search.none") : k(lang, "officer.queue.empty")}</p>
      ) : (
        <ul className="mt-8 divide-y divide-border rounded-lg border border-border bg-card">
          {rows.map((row) => (
            <li key={row.caseId} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-5 py-4">
              <Link href={`${base(lang)}/cases/${row.caseId}`} className="font-semibold tabular-nums underline-offset-4 hover:underline">{row.reference}</Link>
              <span className="flex items-center gap-3 text-sm">
                {row.overdue ? <span className="rounded-full bg-destructive/10 px-2.5 py-0.5 font-semibold text-destructive">{k(lang, "officer.queue.overdue")}</span> : null}
                {row.dueAt ? <span className="tabular-nums">{`${k(lang, "officer.queue.due")} ${formatNairobiDate(row.dueAt)}`}</span> : null}
              </span>
            </li>
          ))}
        </ul>
      )}
      {clock ? <ClockControl lang={lang} back={clock.back} show={clock.show} status={clock.status} action={clock.action} /> : null}
    </main>
  );
}

type Action = (formData: FormData) => Promise<void>;

export function CasePage({ lang, staffRole = null, view, done, error, routeAction, reviewAction, approveAction, draftAction, issueAction, drafted, issued, capped, evidence, clock, suggestAction, aiState, upload, review, money, settlement, replyLink, startReviewAction }: {
  lang: Lang; view: CaseView; done: boolean; error: string | null; routeAction: Action; reviewAction: Action; approveAction: Action;
  draftAction: Action; issueAction: Action; drafted: boolean; issued: boolean;
  /** A compensation draft was reduced by the cap (R05): the officer is told, with the R17 note. */
  capped: boolean;
  /** Panels from their own components (evidence, verification), placed between the drafts and the audit. */
  evidence?: ReactNode;
  /** The settlement panel (instalments and confirmations), placed after the evidence panel. */
  settlement?: ReactNode;
  /** The advocate's reply link (a button, shown while the case awaits the advocate), placed after the settlement. */
  replyLink?: ReactNode;
  /** Starts the money review (advocate_responded -> ledger_review). The button shows at advocate_responded only. */
  startReviewAction?: Action;
  clock?: ClockSlot;
  staffRole?: string | null;
  suggestAction?: Action; aiState?: AiState | null;
  upload?: { stored: StoredStatement | null; error: UploadCode | null; action: Action };
  review?: { data: StatementReview | null; status: ReviewStatus | null; action: Action };
  money?: LedgerSummary | null;
}) {
  const lines = auditLines(view.audit);
  // Only the newest suggestion is offered for review; older ones stay on the record.
  const newest = latestVisible(view.suggestions);
  const newestRoute = newest ? readableRoute(newest.output, ROUTES) : null;
  const newestDetail = newest ? suggestionDetail(newest.output) : null;
  const disputed = view.suggestions.some((s) => JSON.stringify(s.output).includes("R20_FORGERY_OR_FRAUD"));
  // Who the complaint is against: the stored flags, or the same screening worked out again from the type (lib/screening).
  const screening = view.screening ? screeningView(view.screening.respondentType as RespondentType, view.screening.flags) : null;
  return (
    <main lang={lang} className="page flex-1 space-y-12 pt-12 pb-24 md:pt-16">
      <CaseTopRow lang={lang} staffRole={staffRole} />
      <h1 className="text-3xl leading-[1.1] font-semibold tracking-[-0.02em] text-balance md:text-4xl">{k(lang, "officer.case.title", { ref: view.reference })}</h1>
      <p>{k(lang, "officer.case.status")}: {k(lang, statusKey(view.status))}</p>
      {done || drafted || issued ? <p role="status">{k(lang, drafted ? "officer.draft.created" : issued ? "officer.draft.issued" : "officer.case.recorded")}</p> : null}
      {capped ? <p role="status">{k(lang, "officer.draft.capped")}</p> : null}
      {error && !ROUTE_FORM_ERRORS.includes(error) ? <p role="alert">{k(lang, error === "approval" ? "officer.error.approval_not_recorded" : error === "amount" ? "officer.error.amount" : error === "start_review" ? "officer.error.start_review" : "officer.error.not_recorded")}</p> : null}
      {startReviewAction ? <StartMoneyReview lang={lang} caseId={view.id} status={view.status} action={startReviewAction} /> : null}

      <section>
        <h2 className="text-xl leading-snug font-semibold tracking-[-0.01em]">{k(lang, "officer.case.suggestions")}</h2>
        <p className="mt-2 text-sm">{k(lang, "officer.case.suggestion_note")}</p>
        {suggestAction && !canChooseRoute(view.status) ? <p className="mt-4 text-sm">{k(lang, "officer.ai.not_offered")}</p> : null}
        {suggestAction && canChooseRoute(view.status) ? (
          <form action={suggestAction} className="mt-4 space-y-2">
            <input type="hidden" name="lang" value={lang} />
            <input type="hidden" name="caseId" value={view.id} />
            <p className="text-sm">{k(lang, "officer.ai.lead")}</p>
            <PendingSubmit idle={k(lang, "officer.ai.request")} pending={k(lang, "form.working")} />
            {aiState === "asked" ? <p role="status" className="text-sm">{k(lang, "officer.ai.asked")}</p> : null}
            {aiState === "failed" ? <p role="alert" className="text-sm">{k(lang, "officer.ai.failed")}</p> : null}
            {aiState === "corpus" ? <p role="alert" className="text-sm">{k(lang, "officer.ai.corpus")}</p> : null}
            {aiState === "no_text" ? <p role="alert" className="text-sm">{k(lang, "officer.ai.no_text")}</p> : null}
            {aiState === "rule" ? <p role="status" className="text-sm">{k(lang, "officer.ai.rule")}</p> : null}
            {aiState === "both" ? <p role="status" className="text-sm">{k(lang, "officer.ai.both")}</p> : null}
          </form>
        ) : null}
        <UnreadableLine lang={lang} unreadable={view.unreadable} section="suggestions" />
        {newest ? (
          newestRoute === null ? (
            // A stored answer the panel cannot read is said so, and gets no accept or override: there is nothing to decide.
            <p role="alert" className="mt-4 border-t pt-4 text-sm">{k(lang, "officer.case.suggestion_unreadable")}</p>
          ) : (
            <form action={reviewAction} className="mt-4 space-y-2 border-t pt-4">
              <input type="hidden" name="lang" value={lang} />
              <input type="hidden" name="caseId" value={view.id} />
              <input type="hidden" name="suggestionId" value={newest.id} />
              <p className="text-sm">{k(lang, routeKey(newestRoute))}</p>
              {newestDetail ? <SuggestionDetailView lang={lang} detail={newestDetail} /> : null}
              <textarea name="reason" aria-label={k(lang, "officer.case.reason")} className="w-full rounded-md border border-input bg-background p-3 text-base" rows={2} />
              <div className="flex flex-wrap gap-3">
                <Button type="submit" name="action" value="accept">{k(lang, "officer.case.accept")}</Button>
                <Button type="submit" name="action" value="override">{k(lang, "officer.case.override")}</Button>
              </div>
            </form>
          )
        ) : null}
      </section>

      {screening ? (
        <section aria-labelledby="screening-title" className="space-y-2">
          <h2 id="screening-title" className="text-xl leading-snug font-semibold tracking-[-0.01em]">{k(lang, "officer.screening.title")}</h2>
          {screening.flags.includes("R14_OUT_OF_SCOPE_RESPONDENT") ? (
            <div className="space-y-1">
              <p className="text-sm">{k(lang, "officer.screening.r14_lead")}</p>
              <ul className="list-disc pl-5 text-sm">
                {screening.redirectTo.map((name) => <li key={name}>{name}</li>)}
              </ul>
              {view.screening?.respondentType === "state_counsel" ? (
                <p className="text-sm">{k(lang, "officer.screening.prosecutor")}</p>
              ) : null}
            </div>
          ) : null}
          {screening.flags.includes("R15_VERIFICATION_PENDING") ? (
            <p className="text-sm">{k(lang, "officer.screening.r15_pending")}</p>
          ) : null}
          {screening.flags.includes("R23_COSTS_SUIT") ? (
            <CostsSuitFlag lang={lang} startedOn={view.screening?.costsSuitStartedOn ?? null} />
          ) : null}
          <p className="text-sm text-muted-foreground">{k(lang, "officer.screening.pointer")}</p>
        </section>
      ) : null}

      <section>
        <h2 className="text-xl leading-snug font-semibold tracking-[-0.01em]">{k(lang, "officer.case.route_title")}</h2>
        <form action={routeAction} className="mt-4 space-y-2">
          <input type="hidden" name="lang" value={lang} />
          <input type="hidden" name="caseId" value={view.id} />
          <input type="hidden" name="from" value={view.status} />
          <select name="route" className="h-11 max-w-full rounded-md border border-input bg-background px-3 text-base">
            {ROUTES.map((route) => <option key={route} value={route}>{k(lang, routeKey(route))}</option>)}
          </select>
          <p className="text-sm">{k(lang, "officer.case.reason_hint")}</p>
          <textarea name="reason" aria-label={k(lang, "officer.case.reason")} className="w-full rounded-md border border-input bg-background p-3 text-base" rows={3} />
          {/* R03: the answer period, in working days. The default (10) and the limit (60) are app values, not law. */}
          <label htmlFor="working-days" className="block text-sm">{k(lang, "officer.case.working_days")}</label>
          <input id="working-days" type="number" name="workingDays" min={1} max={APP_SETTINGS.maxAnswerWorkingDays} step={1} inputMode="numeric"
            defaultValue={DEFAULT_ADVOCATE_RESPONSE_DAYS.days} required aria-describedby="working-days-hint" className="h-11 w-24 rounded-md border border-input bg-background px-3 text-base" />
          <p id="working-days-hint" className="text-sm">{k(lang, "officer.case.working_days_hint")}</p>
          {error === "working_days" ? <p role="alert" className="text-sm">{k(lang, "officer.error.working_days")}</p> : null}
          {error === "answer_open" ? <p role="alert" className="text-sm">{k(lang, "officer.error.answer_deadline_open")}</p> : null}
          <PendingSubmit idle={k(lang, "officer.case.route_submit")} pending={k(lang, "form.working")} />
        </form>
      </section>

      <section>
        <h2 className="text-xl leading-snug font-semibold tracking-[-0.01em]">{k(lang, "officer.draft.title")}</h2>
        <form action={draftAction} className="mt-4 space-y-2">
          <input type="hidden" name="lang" value={lang} />
          <input type="hidden" name="caseId" value={view.id} />
          <select name="kind" className="h-11 max-w-full rounded-md border border-input bg-background px-3 text-base" aria-label={k(lang, "officer.draft.kind")}>
            {DRAFT_KINDS.map((kind) => <option key={kind} value={kind}>{k(lang, `officer.draft.kind.${kind}`)}</option>)}
          </select>
          <input name="amountKes" inputMode="numeric" placeholder={k(lang, "officer.draft.amount")} className="block h-11 w-full rounded-md border border-input bg-background px-3 text-base" />
          <textarea name="lossCovers" aria-label={k(lang, "officer.draft.loss")} placeholder={k(lang, "officer.draft.loss")} className="block w-full rounded-md border border-input bg-background p-3 text-base" rows={2} />
          <label className="block text-sm"><input type="checkbox" name="matter" /> {k(lang, "officer.draft.matter")}</label>
          <label className="block text-sm"><input type="checkbox" name="civilSuit" /> {k(lang, "officer.draft.civil_suit")}</label>
          <Button type="submit">{k(lang, "officer.draft.create")}</Button>
        </form>
      </section>

      <section>
        <h2 className="text-xl leading-snug font-semibold tracking-[-0.01em]">{k(lang, "officer.case.deadlines")}</h2>
        <UnreadableLine lang={lang} unreadable={view.unreadable} section="deadlines" />
        <ul className="mt-4 space-y-1 text-sm">
          {view.deadlines.map((d, i) => {
            const days = d.startsOn ? servedAfterDays(d.startsOn, d.servedAt) : null;
            return (
              <li key={i}>
                {k(lang, deadlineKindKey(d.kind))} · {k(lang, deadlineStatusKey(d.status))} · {formatNairobiDate(d.dueAt)}
                {days !== null ? ` · ${k(lang, "officer.case.served_info", { days: String(days) })}` : ""}
              </li>
            );
          })}
        </ul>
      </section>

      <section>
        <h2 className="text-xl leading-snug font-semibold tracking-[-0.01em]">{k(lang, "officer.case.drafts")}</h2>
        <UnreadableLine lang={lang} unreadable={view.unreadable} section="drafts" />
        <ul className="mt-4 space-y-3 text-sm">
          {view.drafts.map((d) => (
            <li key={d.id} className="flex items-start justify-between gap-4">
              <div className="min-w-0 space-y-2">
                <p>{k(lang, `officer.draft.kind.${d.kind}`)} v{d.version} · {k(lang, draftStatusKey(d.status))}{d.approvedBy1 ? " · 1" : ""}{d.approvedBy2 ? " · 2" : ""}</p>
                {d.amountCents !== null ? <p>{k(lang, "officer.draft.amount_shown")}: {formatKes(d.amountCents)}</p> : null}
                {/* The text the approvers read. Shown in full, before any approval. */}
                <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed">{bodyForStatus(d.body, d.status, lang, d.kind, view.status)}</pre>
              </div>
              {d.status === "approved" && ORDER_KINDS.includes(d.kind as DraftKind) && view.status === "order_drafted" ? (
                <form action={issueAction}>
                  <input type="hidden" name="lang" value={lang} />
                  <input type="hidden" name="caseId" value={view.id} />
                  <PendingSubmit idle={k(lang, "officer.draft.issue")} pending={k(lang, "form.working")} />
                </form>
              ) : d.status === "draft" ? (
                <form action={approveAction}>
                  <input type="hidden" name="lang" value={lang} />
                  <input type="hidden" name="caseId" value={view.id} />
                  <input type="hidden" name="draftId" value={d.id} />
                  <PendingSubmit idle={k(lang, "officer.case.approve")} pending={k(lang, "form.working")} />
                </form>
              ) : null}
            </li>
          ))}
        </ul>
      </section>

      {disputed ? <p className="text-sm">{k(lang, "officer.case.dispute_options")} {DISPUTED_ROUTING_OPTIONS.join(" / ")}</p> : null}

      {evidence}
      {settlement}
      {replyLink}

      <section>
        <h2 className="text-xl leading-snug font-semibold tracking-[-0.01em]">{k(lang, "officer.case.audit")}</h2>
        <UnreadableLine lang={lang} unreadable={view.unreadable} section="audit" />
        <ol className="mt-4 space-y-1 text-sm">
          {lines.map((line, i) => (
            <li key={i}>{formatNairobiDateTime(line.at)} · {k(lang, `officer.audit.${line.action}`)} · {k(lang, auditEntityKey(line.entity))}</li>
          ))}
        </ol>
      </section>

      {upload ? <EvidenceUpload lang={lang} caseId={view.id} stored={upload.stored} error={upload.error} action={upload.action} /> : null}
      {review ? <StatementReviewTable lang={lang} caseId={view.id} review={review.data} status={review.status} action={review.action} /> : null}
      {clock ? <ClockControl lang={lang} back={clock.back} show={clock.show} status={clock.status} action={clock.action} /> : null}
      {money !== undefined ? <MoneyTrail lang={lang} summary={money} /> : null}
    </main>
  );
}

export function Forbidden({ lang }: { lang: Lang }) {
  return <main lang={lang} className="page pt-12 md:pt-16"><p className="text-lg">{k(lang, "officer.error.only_officers")}</p></main>;
}
