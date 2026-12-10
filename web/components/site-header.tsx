import Link from "next/link";
import { LANGS, t, type Lang, type MessageKey } from "@/lib/i18n";

const HOME_FOR: Record<Lang, string> = { en: "/", sw: "/sw" };

// The ACC-style slate top bar and the synthetic-data strip every page carries (M14).
// Top right, against the edge of the bar: a two-option language switch. The current language
// is the filled pill; the other is a link to the same page in that language. The title stays
// in the content column, with room kept on narrow screens so it never runs under the switch.
export function SiteHeader({ lang }: { lang: Lang }) {
  return (
    <>
      <header className="relative bg-slate text-on-slate">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center px-6 pr-48 lg:pr-6">
          <span className="truncate font-medium">{t(lang, "app.shortName")}</span>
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
      <div role="note" className="border-b border-border bg-muted">
        <p className="mx-auto w-full max-w-6xl px-6 py-2 text-sm text-muted-foreground">
          {t(lang, "banner.syntheticData")}
        </p>
      </div>
    </>
  );
}
