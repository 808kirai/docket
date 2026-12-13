// The fallback for an address outside both language groups (for example /anything). Each language group has its own
// not-found page, so this one only needs to be plain, in English and with a way home.
import Link from "next/link";
import "./globals.css";
import { t } from "@/lib/i18n";

export default function NotFound() {
  return (
    <html lang="en">
      <body className="min-h-full flex flex-col">
        <main className="mx-auto w-full max-w-3xl flex-1 space-y-6 px-6 pt-12 pb-24">
          <h1 className="text-3xl leading-[1.12] font-light tracking-[-0.02em]">{t("en", "notFound.title")}</h1>
          <p className="text-base leading-relaxed">{t("en", "notFound.lead")}</p>
          <Link href="/" className="inline-block rounded-full border px-5 py-2.5 text-sm font-medium">
            {t("en", "notFound.backHome")}
          </Link>
        </main>
      </body>
    </html>
  );
}
