import { LANGS, t } from "@/lib/i18n";

// WP1 "hello" page. Static: it reads nothing at request time, so it prerenders.
// Both languages are shown until the language switch arrives with intake (WP7).
export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-8 px-6 py-12">
      <div
        role="note"
        className="flex flex-col gap-1 rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
      >
        {LANGS.map((lang) => (
          <p key={lang} lang={lang}>
            {t(lang, "banner.syntheticData")}
          </p>
        ))}
      </div>

      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">{t("en", "app.title")}</h1>
        <p lang="sw" className="text-muted-foreground">
          {t("sw", "app.title")}
        </p>
      </header>

      {LANGS.map((lang) => (
        <section key={lang} lang={lang} className="flex flex-col gap-2">
          <h2 className="text-lg font-medium">{t(lang, "home.heading")}</h2>
          <p>{t(lang, "home.intro")}</p>
        </section>
      ))}
    </main>
  );
}
