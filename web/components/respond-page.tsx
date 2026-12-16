import { randomUUID } from "node:crypto";
import { PendingSubmit } from "./pending-submit";
import type { ReactNode } from "react";
import { SiteHeader } from "@/components/site-header";
import { submitReply } from "@/app/(en)/respond/actions";
import type { RespondPage as Page } from "@/lib/advocate-link/page-data";
import { t, type Lang, type MessageKey } from "@/lib/i18n";
import { formatKsh } from "@/lib/money/display";

const POSITIONS = ["admit", "admit_part", "dispute"] as const;
const REASONS = ["fees_claimed", "already_paid_to_client", "paid_to_third_party", "never_received", "other"] as const;
const ERRORS: Record<string, MessageKey> = {
  bad_amount: "respond.error.bad_amount",
  bad_input: "respond.error.bad_input",
  lines_mismatch: "respond.error.lines_mismatch",
  bad_answer: "respond.error.bad_answer",
  link_used: "respond.error.link_used",
  link_expired: "respond.error.link_expired",
  link_revoked: "respond.error.link_revoked",
  case_not_open: "respond.error.case_not_open",
};

interface Props {
  lang: Lang;
  token: string;
  /** null: the page could not read the link (a database fault). */
  data: Page | null;
  done: boolean;
  error: string | null;
}

// The advocate's answer page. Server-rendered, no client script: the form posts to a server action.
// It says what the notice says and nothing about what silence would mean (R03, R07).
export function RespondPage({ lang, token, data, done, error }: Props) {
  const message = (key: MessageKey) => t(lang, key);

  let body: ReactNode;
  if (done) {
    body = <p role="status" className="rounded-xl border bg-card p-6 text-base">{message("respond.done")}</p>;
  } else if (error) {
    body = <p role="alert" className="rounded-xl border border-destructive p-6 text-base text-destructive">{message(ERRORS[error] ?? "respond.error.db_failed")}</p>;
  } else if (data === null) {
    body = <p role="alert" className="rounded-xl border border-destructive p-6 text-base text-destructive">{message("respond.error.db_failed")}</p>;
  } else if (data.state === "open") {
    const lineIds = data.lines.map((line) => line.id).join(",");
    body = (
      <form action={submitReply} className="flex flex-col gap-8">
        <input type="hidden" name="token" value={token} />
        <input type="hidden" name="lang" value={lang} />
        <input type="hidden" name="line_ids" value={lineIds} />
        <input type="hidden" name="submission_id" value={randomUUID()} />

        <section aria-labelledby="amounts" className="flex flex-col gap-4">
          <h2 id="amounts" className="text-lg font-medium">{message("respond.amounts")}</h2>
          {data.lines.map((line) => (
            <fieldset key={line.id} className="rounded-xl border bg-card p-5">
              <legend className="px-1 text-base font-medium">
                {line.description} <span className="tabular-nums">{formatKsh(line.amountCents)}</span>
              </legend>
              <div className="mt-3 flex flex-col gap-3">
                {POSITIONS.map((position) => (
                  <label key={position} className="flex items-center gap-2 text-base">
                    <input type="radio" name={`position_${line.id}`} value={position} required={position === "admit"} />
                    {message(`respond.position.${position}`)}
                  </label>
                ))}
                <label className="flex flex-col gap-1 text-sm">
                  {message("respond.amountLabel")}
                  <input name={`amount_${line.id}`} inputMode="decimal" autoComplete="off" className="h-11 max-w-[16rem] rounded-md border border-input bg-background px-3 text-base tabular-nums" />
                </label>
                <label className="flex flex-col gap-1 text-sm">
                  {message("respond.reasonLabel")}
                  <select name={`reason_${line.id}`} defaultValue="" className="h-11 max-w-[20rem] rounded-md border border-input bg-background px-3 text-base">
                    <option value="" />
                    {REASONS.map((reason) => (
                      <option key={reason} value={reason}>{message(`respond.reason.${reason}`)}</option>
                    ))}
                  </select>
                </label>
              </div>
            </fieldset>
          ))}
        </section>

        <label className="flex flex-col gap-2 text-base">
          {message("respond.statementLabel")}
          <textarea name="statement" rows={5} maxLength={20000} className="rounded-md border border-input bg-background px-3 py-2 text-base" />
        </label>

        <div>
          <PendingSubmit idle={message("respond.submit")} pending={message("form.working")} />
        </div>
      </form>
    );
  } else if (data.state === "nothing") {
    body = <p className="rounded-xl border bg-card p-6 text-base">{message("respond.nothing")}</p>;
  } else {
    body = <p className="rounded-xl border bg-card p-6 text-base">{message(`respond.state.${data.state}`)}</p>;
  }

  return (
    <div lang={lang} className="flex flex-1 flex-col">
      <SiteHeader lang={lang} />
      <main className="page flex-1 pt-12 pb-24 md:pt-16">
        <h1 className="text-3xl leading-[1.1] font-semibold tracking-[-0.02em] text-balance md:text-4xl">{message("respond.title")}</h1>
        {data?.state === "open" && !done && !error ? (
          <>
            <p className="mt-4 max-w-[75ch] text-lg leading-relaxed text-foreground/80">{message("respond.lead")}</p>
            {data.lastDay ? (
              <p className="mt-4 text-base">
                {message("respond.lastDay")}: <span className="tabular-nums">{data.lastDay}</span>
              </p>
            ) : null}
            {data.pastLastDay ? <p className="mt-2 text-base">{message("respond.pastLastDay")}</p> : null}
          </>
        ) : null}
        <div className="mt-8">{body}</div>
      </main>
    </div>
  );
}
