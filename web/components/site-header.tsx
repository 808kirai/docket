import Link from "next/link";
import { Suspense } from "react";
import { t, type Lang } from "../lib/i18n";
import { LanguageLinks } from "./language-links";
import { LanguageSwitch } from "./language-switch";

const HOME_FOR: Record<Lang, string> = { en: "/", sw: "/sw" };
// The staff sign-in page for each language. Public pages link to it, so staff can get in from the site.
export const STAFF_SIGN_IN_FOR: Record<Lang, string> = { en: "/staff/sign-in", sw: "/sw/staff/sign-in" };

// The ACC-style slate top bar and the synthetic-data strip every page carries (M14).
// Top right, against the edge of the bar: a two-option language switch. The current language
// is the filled pill; the other is a link to the same page in that language. Under it, on public
// pages, a small outlined pill goes to staff sign-in (staff pages have their own nav). The title
// stays in the content column, with room kept on narrow screens so it never runs under the switch.
export function SiteHeader({ lang, staff = false }: { lang: Lang; staff?: boolean }) {
  return (
    <>
      <header className="relative bg-slate text-on-slate">
        <div className={`mx-auto flex ${staff ? "h-14" : "h-20"} w-full max-w-6xl items-center px-6 pr-48 lg:pr-6`}>
          <Link href={HOME_FOR[lang]} className="truncate font-medium hover:underline focus-visible:outline-cyan">
            {t(lang, "app.shortName")}
          </Link>
        </div>
        <div className="absolute top-1/2 right-6 flex -translate-y-1/2 flex-col items-end gap-1.5">
          {/* Until the address is known the switch links to the other language's home page. */}
          <Suspense fallback={<LanguageLinks lang={lang} hrefs={HOME_FOR} />}>
            <LanguageSwitch lang={lang} />
          </Suspense>
          {staff ? null : (
            <Link
              href={STAFF_SIGN_IN_FOR[lang]}
              className="rounded-full border border-on-slate/40 px-3 py-1 text-xs font-medium text-on-slate transition-[background-color,transform] duration-150 ease-out hover:bg-on-slate/10 focus-visible:outline-cyan motion-safe:active:scale-[0.97]"
            >
              {t(lang, "nav.staffSignIn")}
            </Link>
          )}
        </div>
      </header>
      <div className="border-b border-border bg-muted">
        <p role="note" className="mx-auto w-full max-w-6xl px-6 py-2 text-sm text-muted-foreground">
          {t(lang, "banner.syntheticData")}
        </p>
      </div>
    </>
  );
}
