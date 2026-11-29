import { SiteHeader } from "@/components/site-header";
import { t, type Lang, type MessageKey } from "@/lib/i18n";

const STEPS = [1, 2, 3, 4, 5] as const;

// Public home page. The one memorable element is the five-step path a complaint follows;
// its steps arrive in sequence on load, the page's only motion that nobody triggered.
export function HomePage({ lang }: { lang: Lang }) {
  return (
    <div lang={lang} className="flex flex-1 flex-col">
      <SiteHeader lang={lang} />

      <main className="mx-auto w-full max-w-5xl flex-1 px-6 pt-16 pb-24 md:pt-24">
        <h1 className="max-w-[20ch] text-4xl leading-[1.08] font-light tracking-[-0.02em] text-balance md:text-[3.25rem]">
          {t(lang, "home.title")}
        </h1>
        <p className="mt-6 max-w-[58ch] text-lg leading-relaxed text-pretty text-muted-foreground">
          {t(lang, "home.lead")}
        </p>

        <section
          aria-labelledby="steps-title"
          className="mt-16 rounded-lg border border-border bg-card p-6 shadow-[var(--card-shadow)] md:mt-20 md:p-8"
        >
          <h2 id="steps-title" className="text-lg font-medium">
            {t(lang, "home.stepsTitle")}
          </h2>
          <ol className="stagger mt-8 grid gap-8 md:grid-cols-5 md:gap-6">
            {STEPS.map((n) => (
              <li
                key={n}
                className="relative flex gap-4 after:absolute after:top-9 after:-bottom-7 after:left-4 after:w-px after:bg-border last:after:hidden md:flex-col md:gap-4 md:after:top-4 md:after:right-[-1rem] md:after:bottom-auto md:after:left-10 md:after:h-px md:after:w-auto"
              >
                <span
                  aria-hidden="true"
                  className={`relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full border text-sm font-medium tabular-nums ${
                    n === 1
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-slate/40 bg-card"
                  }`}
                >
                  {n}
                </span>
                <div className="pt-1 md:pt-0">
                  <h3 className="font-medium">{t(lang, `home.step${n}.title` as MessageKey)}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                    {t(lang, `home.step${n}.body` as MessageKey)}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      </main>
    </div>
  );
}
