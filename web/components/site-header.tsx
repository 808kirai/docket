import Link from "next/link";
import { t, type Lang } from "@/lib/i18n";

const HOME_FOR: Record<Lang, string> = { en: "/", sw: "/sw" };

// The ACC-style slate top bar and the synthetic-data strip every page carries (M14).
export function SiteHeader({ lang }: { lang: Lang }) {
  const other: Lang = lang === "en" ? "sw" : "en";
  return (
    <>
      <header className="bg-slate text-on-slate">
        <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between gap-4 px-6">
          <span className="truncate font-medium">{t(lang, "app.shortName")}</span>
          <Link
            href={HOME_FOR[other]}
            hrefLang={other}
            lang={other}
            aria-label={t(lang, "lang.switchLabel")}
            className="shrink-0 rounded-full border border-on-slate/25 px-3.5 py-1 text-sm text-on-slate-muted transition-colors duration-150 ease-out hover:border-on-slate/60 hover:text-on-slate focus-visible:outline-cyan"
          >
            {t(lang, "lang.switch")}
          </Link>
        </div>
      </header>
      <div role="note" className="border-b border-border bg-muted">
        <p className="mx-auto w-full max-w-5xl px-6 py-2 text-sm text-muted-foreground">
          {t(lang, "banner.syntheticData")}
        </p>
      </div>
    </>
  );
}
