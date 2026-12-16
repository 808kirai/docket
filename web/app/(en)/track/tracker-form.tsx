"use client";
// The tracker's form. The reference and PIN go to the server action; the answer comes back to this form.
// Nothing is put in the URL, and the form shows the status words and the next step only.
import { useActionState } from "react";
import { t, type Lang, type MessageKey } from "../../../lib/i18n";
import { RATE_LIMITED_KEY } from "../../../lib/rate-limit/messages";
import { buttonVariants } from "../../../components/ui/button";
import { FIELD } from "../../../lib/ui/type";
import { checkCase, type TrackState } from "./actions";

const START: TrackState = { state: "idle" };

export function TrackerForm({ lang }: { lang: Lang }) {
  const [state, action, pending] = useActionState(checkCase, START);
  const label = (key: string) => t(lang, key as MessageKey);
  return (
    <form action={action} className="space-y-6">
      <input type="hidden" name="lang" value={lang} />
      <label className="block font-medium">
        {label("track.ref_label")}
        <input name="ref" required autoComplete="off" spellCheck={false} className={`mt-2 ${FIELD}`} />
      </label>
      <label className="block font-medium">
        {label("track.pin_label")}
        <input name="pin" type="password" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required autoComplete="off" className={`mt-2 ${FIELD}`} />
      </label>
      <button type="submit" disabled={pending} className={buttonVariants()}>
        {pending ? label("track.checking") : label("track.submit")}
      </button>

      {state.state === "found" ? (
        <div role="status" className="space-y-2 rounded-md bg-muted p-4">
          <p>{label("track.result_status")}: {state.status}</p>
          <p>{label("track.result_next")}: {state.next}</p>
        </div>
      ) : null}
      {state.state === "refused" ? <p role="alert" className="text-sm">{label("track.refused")}</p> : null}
      {state.state === "limited" ? <p role="alert" className="text-sm">{label(RATE_LIMITED_KEY)}</p> : null}
      {state.state === "unavailable" ? <p role="alert" className="text-sm">{label("track.unavailable")}</p> : null}
    </form>
  );
}
