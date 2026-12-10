// The Commission's case counts by status (0010 dashboard_backlog). The page prints the rows as the view gives
// them: no totals and no ratios are computed here. The CSV is the same rows, logged on each download.
import { StaffNav } from "@/components/staff-nav";
import { Button } from "@/components/ui/button";
import { t, type Lang, type MessageKey } from "@/lib/i18n";
import { statusKey } from "@/lib/officer/labels";
import type { BacklogRow } from "@/lib/dashboard/backlog";

export function DashboardPage({ lang, rows, csvHref, staffRole = null }: { lang: Lang; rows: BacklogRow[]; csvHref: string; staffRole?: string | null }) {
  const label = (key: string) => t(lang, key as MessageKey);
  return (
    <main lang={lang} className="mx-auto w-full max-w-6xl flex-1 space-y-8 px-6 pt-12 pb-24">
      <StaffNav lang={lang} role={staffRole} />
      <h1 className="text-3xl font-light tracking-[-0.02em]">{label("dashboard.title")}</h1>
      <p className="text-muted-foreground">{label("dashboard.lead")}</p>
      <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left text-sm">
        <caption className="sr-only">{label("dashboard.title")}</caption>
        <thead>
          <tr className="border-b">
            <th scope="col" className="py-2 font-medium">{label("dashboard.status")}</th>
            <th scope="col" className="py-2 font-medium">{label("dashboard.count")}</th>
            <th scope="col" className="py-2 font-medium">{label("dashboard.open")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.status} className="border-b">
              <td className="py-2">{label(statusKey(row.status))}</td>
              <td className="py-2">{row.case_count}</td>
              <td className="py-2">{label(row.is_open ? "dashboard.open_yes" : "dashboard.open_no")}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      <a href={csvHref} className="inline-block">
        <Button type="button">{label("dashboard.export")}</Button>
      </a>
    </main>
  );
}

/** Shown to an officer who is signed in but may not see the dashboard. Not the officers' message. */
export function DashboardForbidden({ lang }: { lang: Lang }) {
  return (
    <main lang={lang} className="mx-auto w-full max-w-6xl flex-1 px-6 pt-12 pb-24">
      <p role="alert">{t(lang, "dashboard.forbidden")}</p>
    </main>
  );
}
