// The officer's button that starts the money review (advocate_responded -> ledger_review). It shows at that status only;
// the action reads the status from the database and checks it again.
import { PendingSubmit } from "./pending-submit";
import { t, type Lang } from "../lib/i18n";
import type { CaseStatus } from "../lib/rules/types";

export function StartMoneyReview({ lang, caseId, status, action }: { lang: Lang; caseId: string; status: CaseStatus; action: (formData: FormData) => Promise<void> }) {
  if (status !== "advocate_responded") return null;
  return (
    <form action={action}>
      <input type="hidden" name="lang" value={lang} />
      <input type="hidden" name="caseId" value={caseId} />
      <PendingSubmit idle={t(lang, "officer.case.start_review")} pending={t(lang, "form.working")} />
    </form>
  );
}
