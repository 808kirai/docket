import { PendingSubmit } from "./pending-submit";
import { t, type Lang, type MessageKey } from "../lib/i18n";
import type { SettleStatus, TrackerView } from "../lib/ihadr/tracker";

const ERROR_KEY: Record<string, MessageKey> = {
  payment_not_confirmed_by_officer: "officer.payment.error.payment_not_confirmed_by_officer",
  paid_instalment_is_final: "officer.payment.error.paid_instalment_is_final",
  already_confirmed: "officer.payment.error.already_confirmed",
  bad_request: "officer.payment.error.bad_request",
  forbidden: "officer.payment.error.forbidden",
  db_failed: "officer.payment.error.db_failed",
};

/**
 * The settlement's instalments on the case page: amount, due date in Nairobi, paid or not, and who confirmed it.
 * An officer confirms an unpaid one with a button; the database checks the officer again.
 */
export function OfficerSettlementTracker({ lang, caseId, tracker, status, action }: {
  lang: Lang;
  caseId: string;
  tracker: TrackerView | null;
  status: SettleStatus | null;
  action: (formData: FormData) => Promise<void>;
}) {
  // Nothing is shown for a case that is not in settlement or reopened: no title, no line, no empty panel.
  if (tracker === null) return null;
  let message: string | null = null;
  if (status?.kind === "confirmed") message = t(lang, "officer.payment.confirmed");
  else if (status?.kind === "error") message = t(lang, ERROR_KEY[status.code] ?? "officer.payment.error.db_failed");

  return (
    <section aria-labelledby="settlement-title" className="space-y-3 border-t pt-8">
      <h2 id="settlement-title" className="text-xl leading-snug font-semibold tracking-[-0.01em]">{t(lang, "officer.payment.title")}</h2>
      <p className="text-sm">{t(lang, "officer.payment.lead")}</p>
      {tracker?.missed ? <p role="alert" className="text-sm">{t(lang, "instalment.missed.notice")}</p> : null}
      {message ? <p role="status" className="text-sm">{message}</p> : null}
      {!tracker || tracker.lines.length === 0 ? (
        <p className="text-sm">{t(lang, "officer.payment.empty")}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b">
                <th className="py-2 pr-3 font-normal">{t(lang, "officer.payment.col.amount")}</th>
                <th className="py-2 pr-3 font-normal">{t(lang, "officer.payment.col.due")}</th>
                <th className="py-2 pr-3 font-normal">{t(lang, "officer.payment.col.status")}</th>
                <th className="py-2 pr-3 font-normal">{t(lang, "officer.payment.col.confirmed")}</th>
                <th className="py-2 pr-3 font-normal"><span className="sr-only">{t(lang, "officer.payment.col.action")}</span></th>
              </tr>
            </thead>
            <tbody>
              {tracker.lines.map((line) => (
                <tr key={line.id} className="border-b align-top">
                  <td className="py-2 pr-3 tabular-nums">{line.amountText}</td>
                  <td className="py-2 pr-3 tabular-nums">{line.dueText}</td>
                  <td className="py-2 pr-3">{line.paid ? t(lang, "officer.payment.status.paid") : t(lang, "officer.payment.status.unpaid")}</td>
                  <td className="py-2 pr-3">
                    {line.paid ? (line.confirmedBy ?? t(lang, "officer.payment.confirmed_by_officer")) : ""}
                  </td>
                  <td className="py-2 pr-3">
                    {line.paid ? null : (
                      <form action={action}>
                        <input type="hidden" name="lang" value={lang} />
                        <input type="hidden" name="caseId" value={caseId} />
                        <input type="hidden" name="instalmentId" value={line.id} />
                        <PendingSubmit variant="outline" idle={t(lang, "officer.payment.confirm")} pending={t(lang, "form.working")} />
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
