"use client";
// The officer's button for the advocate's reply link. The link is shown once, in this form, so the officer can copy it.
// Nothing is kept in the page's address or in the browser's storage.
import { useActionState } from "react";
import { t, type Lang, type MessageKey } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import type { ReplyLinkState } from "@/app/(en)/staff/cases/[id]/reply-link-action";

type Action = (previous: ReplyLinkState, formData: FormData) => Promise<ReplyLinkState>;

const START: ReplyLinkState = { status: "idle" };

const REFUSAL_KEY: Record<string, string> = {
  forbidden: "officer.error.only_officers",
  no_case: "officer.replyLink.failed",
  wrong_status: "officer.replyLink.wrong_status",
  no_advocate: "officer.verify.no_advocate",
};

export function OfficerReplyLink({ lang, caseId, action }: { lang: Lang; caseId: string; action: Action }) {
  const [state, formAction, pending] = useActionState(action, START);
  const label = (key: string) => t(lang, key as MessageKey);
  return (
    <section>
      <h2 className="text-xl leading-snug font-semibold tracking-[-0.01em]">{label("officer.replyLink.title")}</h2>
      <form action={formAction} className="mt-4 space-y-3">
        <input type="hidden" name="lang" value={lang} />
        <input type="hidden" name="caseId" value={caseId} />
        <p className="text-sm">{label("officer.replyLink.lead")}</p>
        <Button type="submit" disabled={pending}>{label("officer.replyLink.button")}</Button>
      </form>
      {state.status === "made" ? (
        <div role="status" className="mt-4 space-y-2 text-sm">
          <p>{label("officer.replyLink.done")}</p>
          <label className="block">
            {label("officer.replyLink.url_label")}
            <input
              readOnly
              value={`${window.location.origin}${state.path}`}
              onFocus={(event) => event.currentTarget.select()}
              className="mt-1 block w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-xs"
            />
          </label>
        </div>
      ) : null}
      {state.status === "refused" ? <p role="alert" className="mt-4 text-sm">{label(REFUSAL_KEY[state.code] ?? "officer.replyLink.failed")}</p> : null}
      {state.status === "failed" ? <p role="alert" className="mt-4 text-sm">{label("officer.replyLink.failed")}</p> : null}
    </section>
  );
}
