import { PendingSubmit } from "./pending-submit";
import { t, type Lang } from "@/lib/i18n";
import { CLOCK_DAY_CHOICES, clockMessageKey, type ClockStatus } from "@/lib/officer/clock";

/**
 * The demo clock on an officer screen. It renders nothing unless `show` is true (DEMO_MODE=true on the server),
 * so a live copy never shows it. `status` is the result of the last move, from the page's query string.
 */
export function ClockControl({ lang, back, show, status, action }: {
  lang: Lang;
  back: string;
  show: boolean;
  status: ClockStatus | null;
  action: (formData: FormData) => Promise<void>;
}) {
  if (!show) return null;
  return (
    <section aria-labelledby="demo-clock-title" className="space-y-3 border-t pt-8">
      <h2 id="demo-clock-title" className="text-xl leading-snug font-semibold tracking-[-0.01em]">{t(lang, "officer.clock.title")}</h2>
      <p className="text-sm">{t(lang, "officer.clock.lead")}</p>
      {status ? <p role="status" className="text-sm">{t(lang, clockMessageKey(status))}</p> : null}
      <form action={action} className="flex flex-wrap items-end gap-3">
        <input type="hidden" name="lang" value={lang} />
        <input type="hidden" name="back" value={back} />
        <label className="flex flex-col gap-1 text-sm">
          {t(lang, "officer.clock.days")}
          <select name="days" defaultValue="1" className="h-9 max-w-full rounded-md border bg-background px-2">
            {CLOCK_DAY_CHOICES.map((days) => (
              <option key={days} value={days}>{days}</option>
            ))}
          </select>
        </label>
        <PendingSubmit variant="outline" idle={t(lang, "officer.clock.submit")} pending={t(lang, "form.working")} />
      </form>
    </section>
  );
}
