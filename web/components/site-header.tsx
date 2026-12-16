import Link from "next/link";
import { Suspense } from "react";
import { t, type Lang } from "../lib/i18n";
import { LanguageLinks } from "./language-links";
import { LanguageSwitch } from "./language-switch";

const HOME_FOR: Record<Lang, string> = { en: "/", sw: "/sw" };
// The staff sign-in page for each language. Public pages link to it, so staff can get in from the site.
export const STAFF_SIGN_IN_FOR: Record<Lang, string> = { en: "/staff/sign-in", sw: "/sw/staff/sign-in" };

// The ACC-style slate top bar and the synthetic-data strip every page carries (M14).
// One row, 64px tall (on a phone the controls wrap under the title), on the same left edge as the page: the title on the left; on the right the
// two-option language switch (the current language is the filled pill, the other is a link to the
// same page in that language) and then, on public pages, an outlined pill to staff sign-in (staff
// pages have their own nav).
export function SiteHeader({ lang, staff = false }: { lang: Lang; staff?: boolean }) {
  return (
    <>
      <header className="page flex min-h-16 flex-wrap items-center justify-between gap-x-4 gap-y-2 bg-slate py-3 text-on-slate sm:flex-nowrap sm:py-0">
        <Link
          href={HOME_FOR[lang]}
          className="min-w-0 truncate text-base font-semibold tracking-[-0.01em] hover:underline focus-visible:outline-cyan md:text-lg"
        >
          {t(lang, "app.shortName")}
        </Link>
        <div className="flex flex-wrap items-center gap-2 sm:shrink-0 sm:gap-3">
          {/* Until the address is known the switch links to the other language's home page. */}
          <Suspense fallback={<LanguageLinks lang={lang} hrefs={HOME_FOR} />}>
            <LanguageSwitch lang={lang} />
          </Suspense>
          {staff ? null : (
            <Link
              href={STAFF_SIGN_IN_FOR[lang]}
              className="inline-flex h-9 items-center rounded-full border border-on-slate/50 px-3 text-xs font-semibold sm:px-4 sm:text-sm whitespace-nowrap text-on-slate transition-[background-color,transform] duration-150 ease-out hover:bg-on-slate/10 focus-visible:outline-cyan motion-safe:active:scale-[0.97]"
            >
              {t(lang, "nav.staffSignIn")}
            </Link>
          )}
        </div>
      </header>
      <div className="border-b border-border bg-muted">
        <p role="note" className="page py-2 text-sm text-foreground/80">
          {t(lang, "banner.syntheticData")}
        </p>
      </div>
    </>
  );
}
