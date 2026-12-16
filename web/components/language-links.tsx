// The two-option language switch as it is drawn: the current language is the filled pill, the other is a link.
import Link from "next/link";
import { LANGS, t, type Lang, type MessageKey } from "../lib/i18n";

export function LanguageLinks({ lang, hrefs }: { lang: Lang; hrefs: Record<Lang, string> }) {
  return (
    <nav aria-label={t(lang, "lang.label")} className="flex h-9 items-center rounded-full border border-on-slate/30 p-0.5 text-xs sm:text-sm">
      {LANGS.map((option) => {
        const name = t(lang, `lang.name.${option}` as MessageKey);
        const pill = "inline-flex h-full items-center rounded-full px-3 whitespace-nowrap sm:px-3.5 transition-colors duration-150 ease-out";
        return option === lang ? (
          <span key={option} lang={option} aria-current="page" className={`${pill} bg-on-slate font-semibold text-slate`}>
            {name}
          </span>
        ) : (
          <Link
            key={option}
            href={hrefs[option]}
            // Fetched on click only: a prefetch would render the whole page in the other language each time.
            prefetch={false}
            hrefLang={option}
            lang={option}
            className={`${pill} font-medium text-on-slate-muted hover:text-on-slate focus-visible:outline-cyan`}
          >
            {name}
          </Link>
        );
      })}
    </nav>
  );
}
