// The page for an address that does not exist, or a record that is gone (an old link after a reseed). It says so in
// plain words and offers one way on: the case queue on the staff pages, the home page everywhere else.
import Link from "next/link";
import { SiteHeader } from "./site-header";
import { t, type Lang } from "../lib/i18n";
import { PAGE_TITLE } from "../lib/ui/type";
import { buttonVariants } from "./ui/button";

const HOME_FOR: Record<Lang, string> = { en: "/", sw: "/sw" };
const QUEUE_FOR: Record<Lang, string> = { en: "/staff/queue", sw: "/sw/staff/queue" };

export function NotFoundPage({ lang, staff = false }: { lang: Lang; staff?: boolean }) {
  const onward = staff
    ? { href: QUEUE_FOR[lang], label: t(lang, "officer.case.backToQueue") }
    : { href: HOME_FOR[lang], label: t(lang, "notFound.backHome") };
  return (
    <div lang={lang} className="flex flex-1 flex-col">
      <SiteHeader lang={lang} staff={staff} />
      <main className="page flex-1 space-y-6 pt-12 pb-24 md:pt-16">
        <h1 className={PAGE_TITLE}>{t(lang, "notFound.title")}</h1>
        <p className="max-w-[60ch] text-lg leading-relaxed text-foreground/80">{t(lang, "notFound.lead")}</p>
        <Link href={onward.href} className={buttonVariants({ variant: "outline" })}>
          {onward.label}
        </Link>
      </main>
    </div>
  );
}
