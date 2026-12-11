// The two-option language switch as it is drawn: the current language is the filled pill, the other is a link.
import Link from "next/link";
import { LANGS, t, type Lang, type MessageKey } from "../lib/i18n";

export function LanguageLinks({ lang, hrefs }: { lang: Lang; hrefs: Record<Lang, string> }) {
  return (
    <nav aria-label={t(lang, "lang.label")} className="flex rounded-full border border-on-slate/25 p-0.5 text-sm">
      {LANGS.map((option) => {
        const name = t(lang, `lang.name.${option}` as MessageKey);
        const pill = "rounded-full px-3 py-1 transition-colors duration-150 ease-out";
        return option === lang ? (
          <span key={option} lang={option} aria-current="page" className={`${pill} bg-on-slate font-medium text-slate`}>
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
            className={`${pill} text-on-slate-muted hover:text-on-slate focus-visible:outline-cyan`}
          >
            {name}
          </Link>
        );
      })}
    </nav>
  );
}
