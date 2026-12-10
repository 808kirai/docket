import Link from "next/link";
import { LANGS, t, type Lang, type MessageKey } from "../lib/i18n";

const HOME_FOR: Record<Lang, string> = { en: "/", sw: "/sw" };
// The staff sign-in page for each language. Public pages link to it, so staff can get in from the site.
export const STAFF_SIGN_IN_FOR: Record<Lang, string> = { en: "/staff/sign-in", sw: "/sw/staff/sign-in" };

// The ACC-style slate top bar and the synthetic-data strip every page carries (M14).
// Top right, against the edge of the bar: a two-option language switch. The current language
// is the filled pill; the other is a link to the same page in that language. The title stays
// in the content column, with room kept on narrow screens so it never runs under the switch.
export function SiteHeader({ lang }: { lang: Lang }) {
  return (
    <>
      <header className="relative bg-slate text-on-slate">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center px-6 pr-48 lg:pr-6">
          <Link href={HOME_FOR[lang]} className="truncate font-medium hover:underline focus-visible:outline-cyan">
            {t(lang, "app.shortName")}
          </Link>
        </div>
        <nav
          aria-label={t(lang, "lang.label")}
          className="absolute top-1/2 right-6 flex -translate-y-1/2 rounded-full border border-on-slate/25 p-0.5 text-sm"
        >
          {LANGS.map((option) => {
            const name = t(lang, `lang.name.${option}` as MessageKey);
            const pill = "rounded-full px-3 py-1 transition-colors duration-150 ease-out";
            return option === lang ? (
              <span
                key={option}
                lang={option}
                aria-current="page"
                className={`${pill} bg-on-slate font-medium text-slate`}
              >
                {name}
              </span>
            ) : (
              <Link
                key={option}
                href={HOME_FOR[option]}
                hrefLang={option}
                lang={option}
                className={`${pill} text-on-slate-muted hover:text-on-slate focus-visible:outline-cyan`}
              >
                {name}
              </Link>
            );
          })}
        </nav>
      </header>
      <div className="border-b border-border bg-muted">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-1 px-6 py-2 text-sm">
          <p role="note" className="text-muted-foreground">{t(lang, "banner.syntheticData")}</p>
          <Link href={STAFF_SIGN_IN_FOR[lang]} className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-cyan">
            {t(lang, "nav.staffSignIn")}
          </Link>
        </div>
      </div>
    </>
  );
}
