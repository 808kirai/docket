// The Commission's case counts by status (0010 dashboard_backlog). The page prints the rows as the view gives
// them: no totals and no ratios are computed here. The CSV is the same rows, logged on each download.
import { StaffNav } from "@/components/staff-nav";
import { buttonVariants } from "@/components/ui/button";
import { t, type Lang, type MessageKey } from "@/lib/i18n";
import { statusKey } from "@/lib/officer/labels";
import type { BacklogRow } from "@/lib/dashboard/backlog";

export function DashboardPage({ lang, rows, csvHref, staffRole = null }: { lang: Lang; rows: BacklogRow[]; csvHref: string; staffRole?: string | null }) {
  const label = (key: string) => t(lang, key as MessageKey);
  return (
    <main lang={lang} className="page flex-1 space-y-8 pt-12 pb-24 md:pt-16">
      <StaffNav lang={lang} role={staffRole} />
      <h1 className="text-3xl leading-[1.1] font-semibold tracking-[-0.02em] text-balance md:text-4xl">{label("dashboard.title")}</h1>
      <p className="max-w-[75ch] text-lg leading-relaxed text-foreground/80">{label("dashboard.lead")}</p>
      <div className="overflow-x-auto rounded-lg border border-border bg-card shadow-[var(--card-shadow)]">
      <table className="w-full border-collapse text-left">
        <caption className="sr-only">{label("dashboard.title")}</caption>
        <thead>
          <tr className="border-b border-border bg-muted">
            <th scope="col" className="px-5 py-3 font-semibold">{label("dashboard.status")}</th>
            <th scope="col" className="px-5 py-3 text-right font-semibold">{label("dashboard.count")}</th>
            <th scope="col" className="px-5 py-3 font-semibold">{label("dashboard.open")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.status} className="border-b border-border last:border-b-0">
              <td className="px-5 py-3">{label(statusKey(row.status))}</td>
              <td className="px-5 py-3 text-right font-semibold tabular-nums">{row.case_count}</td>
              <td className="px-5 py-3">{label(row.is_open ? "dashboard.open_yes" : "dashboard.open_no")}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      <a href={csvHref} className={buttonVariants()}>
        {label("dashboard.export")}
      </a>
    </main>
  );
}

/** Shown to an officer who is signed in but may not see the dashboard. Not the officers' message. */
export function DashboardForbidden({ lang }: { lang: Lang }) {
  return (
    <main lang={lang} className="page flex-1 pt-12 pb-24 md:pt-16">
      <p role="alert">{t(lang, "dashboard.forbidden")}</p>
    </main>
  );
}
