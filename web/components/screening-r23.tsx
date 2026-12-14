// The R23 flag on the officer's screening panel: the complainant says the advocate has started legal proceedings to
// recover unpaid costs. A suggestion for the officer only. The complaint is still received and nothing is routed or
// rejected here. Relative imports, so it renders in a test.
import { t, type Lang } from "../lib/i18n";

export function CostsSuitFlag({ lang, startedOn }: { lang: Lang; startedOn: string | null }) {
  return (
    <div className="space-y-1">
      <p className="text-sm">{t(lang, "officer.screening.r23")}</p>
      {startedOn ? <p className="text-sm">{t(lang, "officer.screening.r23_date").replace("{date}", startedOn)}</p> : null}
    </div>
  );
}
