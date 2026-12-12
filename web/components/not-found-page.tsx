// The page for an address that does not exist, or a record that is gone (an old link after a reseed). It says so in
// plain words and offers one way on: the case queue on the staff pages, the home page everywhere else.
import Link from "next/link";
import { SiteHeader } from "./site-header";
import { t, type Lang } from "../lib/i18n";

const HOME_FOR: Record<Lang, string> = { en: "/", sw: "/sw" };
const QUEUE_FOR: Record<Lang, string> = { en: "/staff/queue", sw: "/sw/staff/queue" };

export function NotFoundPage({ lang, staff = false }: { lang: Lang; staff?: boolean }) {
  const onward = staff
    ? { href: QUEUE_FOR[lang], label: t(lang, "officer.case.backToQueue") }
    : { href: HOME_FOR[lang], label: t(lang, "notFound.backHome") };
  return (
    <div lang={lang} className="flex flex-1 flex-col">
      <SiteHeader lang={lang} staff={staff} />
      <main className="mx-auto w-full max-w-3xl flex-1 space-y-6 px-6 pt-12 pb-24">
        <h1 className="text-3xl leading-[1.12] font-light tracking-[-0.02em]">{t(lang, "notFound.title")}</h1>
        <p className="text-base leading-relaxed text-muted-foreground">{t(lang, "notFound.lead")}</p>
        <Link
          href={onward.href}
          className="inline-block rounded-full border border-border px-5 py-2.5 text-sm font-medium transition-colors duration-150 ease-out hover:bg-muted focus-visible:outline-cyan"
        >
          {onward.label}
        </Link>
      </main>
    </div>
  );
}
