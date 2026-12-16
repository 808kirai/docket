// The advocate verification panel on the case page. The officer looks the advocate up on the register, picks
// the candidate or "none of these", and confirms. Wording: "confirmed by an officer". Never "verified" as fact.
import { PendingSubmit } from "./pending-submit";
import { t, type Lang, type MessageKey } from "@/lib/i18n";
import type { VerificationTarget } from "@/lib/officer/verify";
import type { RegisterLookup } from "@/lib/verification/types";

type Action = (formData: FormData) => Promise<void>;

export function VerificationPanel({
  lang, path, target, lookup, query, action, verified, error,
}: {
  lang: Lang;
  /** The case page's path in this language, used by the lookup form. */
  path: string;
  target: VerificationTarget;
  lookup: RegisterLookup | null;
  query: { name: string; admissionNo: string } | null;
  action: Action;
  verified: boolean;
  error: boolean;
}) {
  const label = (key: string) => t(lang, key as MessageKey);
  const advocate = target.advocate;
  return (
    <section>
      <h2 className="text-xl leading-snug font-semibold tracking-[-0.01em]">{label("officer.verify.title")}</h2>

      {verified ? <p role="status" className="mt-4 text-sm">{label("officer.verify.recorded")}</p> : null}
      {error ? <p role="alert" className="mt-4 text-sm">{label("officer.error.verify")}</p> : null}

      {!advocate ? (
        <p className="mt-4 text-sm">{label("officer.verify.no_advocate")}</p>
      ) : (
        <>
          <p className="mt-4 text-sm">
            {advocate.verifiedAt && advocate.onRoll !== null
              ? `${label("officer.verify.confirmed")}: ${label(advocate.onRoll ? "officer.verify.roll_yes" : "officer.verify.roll_no")}, ${label(`officer.verify.status.${advocate.practisingStatus}`)}`
              : label("officer.verify.not_confirmed")}
          </p>

          <form method="get" action={path} className="mt-6 space-y-3 text-sm">
            <h3 className="font-semibold">{label("officer.verify.search_heading")}</h3>
            <label className="block">
              {label("officer.verify.search_name")}
              <input name="vq" defaultValue={query?.name ?? advocate.fullName} className="mt-1 block h-11 w-full max-w-md rounded-md border border-input bg-background px-3 text-base" />
            </label>
            <label className="block">
              {label("officer.verify.search_adm")}
              <input name="vadm" defaultValue={query?.admissionNo ?? advocate.admissionNo ?? ""} className="mt-1 block h-11 w-full max-w-md rounded-md border border-input bg-background px-3 text-base" />
            </label>
            <PendingSubmit variant="outline" idle={label("officer.verify.search_button")} pending={label("form.working")} />
          </form>

          {lookup ? (
            <form action={action} className="mt-6 space-y-3 text-sm">
              <input type="hidden" name="lang" value={lang} />
              <input type="hidden" name="caseId" value={target.caseId} />
              <h3 className="font-semibold">{label("officer.verify.candidates")}</h3>
              {lookup.matches.length === 0 ? (
                <p>{label("officer.verify.none_found")}</p>
              ) : (
                <ul className="space-y-2">
                  {lookup.matches.map((m) => (
                    <li key={m.entry.admissionNo}>
                      <label className="flex gap-3">
                        <input type="radio" name="choice" value={`match:${m.entry.admissionNo}`} required />
                        <span>
                          {m.entry.fullName} · {m.entry.admissionNo} · {m.entry.firm ?? ""} · {label(`officer.verify.status.${m.entry.practisingStatus}`)}
                          {m.nameDiffers ? ` · ${label("officer.verify.name_differs")}` : ""}
                          {m.admissionNoDiffers ? ` · ${label("officer.verify.adm_differs")}` : ""}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              )}
              <label className="flex gap-3">
                <input type="radio" name="choice" value="none_of_these" required />
                <span>{label("officer.verify.choose_none")}</span>
              </label>
              <label className="flex gap-3">
                <input type="radio" name="choice" value="not_on_roll" required />
                <span>{label("officer.verify.choose_not_on_roll")}</span>
              </label>
              <PendingSubmit variant="outline" idle={label("officer.verify.confirm_button")} pending={label("form.working")} />
            </form>
          ) : null}
        </>
      )}
    </section>
  );
}
