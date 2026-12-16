import { Button } from "./ui/button";
import { formatKesCents } from "../lib/advocate-link/money";
import { t, type Lang } from "../lib/i18n";
import { FLOW_DIRECTIONS } from "../lib/ledger/rows";
import type { StatementReview } from "../lib/officer/evidence";
import { directionKey, reviewErrorKey, type ReviewStatus } from "../lib/officer/statement-review";
import { FLAG_KEY } from "../lib/officer/upload";

/**
 * The officer's review of the latest statement: tick the rows that belong to the case, pick the direction of each.
 * No row is ticked and no direction is chosen for the officer. Saving sends only what is ticked.
 */
export function StatementReviewTable({ lang, caseId, review, status, action }: {
  lang: Lang;
  caseId: string;
  review: StatementReview | null;
  status: ReviewStatus | null;
  action: (formData: FormData) => Promise<void>;
}) {
  let message: string | null = null;
  if (status?.kind === "saved") {
    message = t(lang, "officer.review.saved").replace("{saved}", String(status.saved));
  } else if (status?.kind === "error") {
    message = t(lang, reviewErrorKey(status.code)).replace("{row}", String(status.row ?? ""));
  }
  return (
    <section aria-labelledby="statement-review-title" className="space-y-3 border-t pt-8">
      <h2 id="statement-review-title" className="text-xl leading-snug font-semibold tracking-[-0.01em]">{t(lang, "officer.review.title")}</h2>
      <p className="text-sm">{t(lang, "officer.review.lead")}</p>
      {/* The flag is the parser's check, stored at upload. It is a suggestion to look, not a verdict. */}
      {review?.check ? <p className="text-sm">{t(lang, FLAG_KEY[review.check])}</p> : null}
      {message ? <p role="status" className="text-sm">{message}</p> : null}
      {!review || review.rows.length === 0 ? (
        <p className="text-sm">{t(lang, "officer.review.empty")}</p>
      ) : (
        <form action={action} className="space-y-4">
          <input type="hidden" name="lang" value={lang} />
          <input type="hidden" name="caseId" value={caseId} />
          <input type="hidden" name="documentId" value={review.documentId} />
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b">
                  <th className="py-2 pr-3 font-normal">{t(lang, "officer.review.col.pick")}</th>
                  <th className="py-2 pr-3 font-normal">{t(lang, "officer.review.col.date")}</th>
                  <th className="py-2 pr-3 font-normal">{t(lang, "officer.review.col.details")}</th>
                  <th className="py-2 pr-3 font-normal">{t(lang, "officer.review.col.paid")}</th>
                  <th className="py-2 pr-3 font-normal">{t(lang, "officer.review.col.withdrawn")}</th>
                  <th className="py-2 pr-3 font-normal">{t(lang, "officer.review.col.direction")}</th>
                </tr>
              </thead>
              <tbody>
                {review.rows.map((row) => (
                  <tr key={row.id} id={`statement-row-${row.row_no}`} className="border-b align-top">
                    <td className="py-2 pr-3">
                      <input type="checkbox" name={`pick_${row.row_no}`} value="1" aria-label={`${t(lang, "officer.review.col.pick")} ${row.row_no}`} />
                    </td>
                    <td className="py-2 pr-3 tabular-nums">{row.occurred_on}</td>
                    <td className="py-2 pr-3">{row.details ?? ""}</td>
                    <td className="py-2 pr-3 tabular-nums">{row.paid_in_cents > 0 ? `KSh ${formatKesCents(row.paid_in_cents)}` : ""}</td>
                    <td className="py-2 pr-3 tabular-nums">{row.withdrawn_cents > 0 ? `KSh ${formatKesCents(row.withdrawn_cents)}` : ""}</td>
                    <td className="py-2 pr-3">
                      <select name={`dir_${row.row_no}`} defaultValue="" aria-label={`${t(lang, "officer.review.col.direction")} ${row.row_no}`} className="h-9 max-w-xs rounded-md border bg-background px-2">
                        <option value="">{t(lang, "officer.review.direction.none")}</option>
                        {FLOW_DIRECTIONS.map((direction) => (
                          <option key={direction} value={direction}>{t(lang, directionKey(direction))}</option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Button type="submit" variant="outline">{t(lang, "officer.review.submit")}</Button>
        </form>
      )}
    </section>
  );
}
