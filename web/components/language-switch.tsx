"use client";
// The switch for the page being read. It needs the address, which is only known in the browser or at request time, so
// the header wraps it in Suspense.
import { usePathname, useSearchParams } from "next/navigation";
import type { Lang } from "../lib/i18n";
import { switchHref } from "../lib/lang-path";
import { LanguageLinks } from "./language-links";

export function LanguageSwitch({ lang }: { lang: Lang }) {
  const pathname = usePathname();
  const query = useSearchParams()?.toString() ?? "";
  return <LanguageLinks lang={lang} hrefs={{ en: switchHref("en", pathname, query), sw: switchHref("sw", pathname, query) }} />;
}
