// The officer's "Settlement agreed" form, shown on a case in ihadr. The officer types the terms and each instalment's
// amount (whole shillings) and last day to pay. Nothing is suggested or pre-filled with an amount.
import { PendingSubmit } from "./pending-submit";
import type { Lang } from "../lib/i18n";
import { t, type MessageKey } from "../lib/i18n";

const INSTALMENT_ROWS = 3;
const ERRORS: Record<string, MessageKey> = {
  terms_required: "officer.settlement.error.terms_required",
  terms_too_long: "officer.settlement.error.terms_too_long",
  no_instalments: "officer.settlement.error.no_instalments",
  bad_amount: "officer.settlement.error.bad_amount",
  not_whole_shillings: "officer.settlement.error.not_whole_shillings",
  bad_date: "officer.settlement.error.bad_date",
  not_ihadr: "officer.settlement.error.not_ihadr",
  incomplete_settlement: "officer.settlement.error.incomplete_settlement",
  settlement_exists: "officer.settlement.error.settlement_exists",
  move_failed: "officer.settlement.error.move_failed",
  save_failed: "officer.settlement.error.save_failed",
};

interface Props {
  lang: Lang;
  caseId: string;
  /** From the page's query string: "saved", an error code, or null when nothing was just submitted. */
  result: string | null;
  action: (formData: FormData) => Promise<void>;
}

export function OfficerSettlementSetup({ lang, caseId, result, action }: Props) {
  if (result === "saved") {
    return (
      <section aria-labelledby="settlement-title" className="space-y-3 border-t pt-8">
        <h2 id="settlement-title" className="text-xl leading-snug font-semibold tracking-[-0.01em]">{t(lang, "officer.settlement.title")}</h2>
        <p role="status" className="text-sm">{t(lang, "officer.settlement.done")}</p>
      </section>
    );
  }
  return (
    <section aria-labelledby="settlement-title" className="space-y-4 border-t pt-8">
      <h2 id="settlement-title" className="text-xl leading-snug font-semibold tracking-[-0.01em]">{t(lang, "officer.settlement.title")}</h2>
      <p className="text-sm">{t(lang, "officer.settlement.lead")}</p>
      {result && result !== "saved" ? (
        <p role="alert" className="text-sm text-destructive">{t(lang, ERRORS[result] ?? "officer.settlement.error.save_failed")}</p>
      ) : null}
      <form action={action} className="space-y-4">
        <input type="hidden" name="lang" value={lang} />
        <input type="hidden" name="caseId" value={caseId} />
        <label className="flex flex-col gap-1 text-sm">
          {t(lang, "officer.settlement.terms")}
          <textarea name="terms" rows={3} maxLength={2000} className="w-full rounded-md border border-input bg-background p-3 text-base" />
        </label>
        <fieldset className="space-y-3">
          <legend className="text-sm font-medium">{t(lang, "officer.settlement.instalments")}</legend>
          {Array.from({ length: INSTALMENT_ROWS }, (_, i) => (
            <div key={i} className="flex flex-wrap items-end gap-3">
              <label className="flex flex-col gap-1 text-sm">
                {t(lang, "officer.settlement.amount")}
                <input name="amount" inputMode="numeric" autoComplete="off" className="h-9 w-48 rounded-md border px-2 tabular-nums" />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                {t(lang, "officer.settlement.due")}
                <input name="lastDay" type="date" className="h-9 rounded-md border px-2" />
              </label>
            </div>
          ))}
        </fieldset>
        <PendingSubmit variant="outline" idle={t(lang, "officer.settlement.submit")} pending={t(lang, "form.working")} />
      </form>
    </section>
  );
}
