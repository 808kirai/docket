import type { CSSProperties } from "react";
import { SiteHeader } from "@/components/site-header";
import { t, type Lang, type MessageKey } from "@/lib/i18n";

const STEPS = [1, 2, 3, 4, 5] as const;

// Entrance timeline (docs/design.md, Motion). This page is seen rarely and explains the
// process, so it gets a one-time entrance: the headline leads, the lead sentence and the five
// steps follow with shrinking gaps. The top bar, strip, card and section heading stay still.
const STEP_DELAYS_MS = [160, 260, 345, 415, 475] as const;

function enter(delayMs: number, risePx: number, durationMs = 500): CSSProperties {
  return {
    "--delay": `${delayMs}ms`,
    "--rise": `${risePx}px`,
    "--dur": `${durationMs}ms`,
  } as CSSProperties;
}

// Public home page. The one memorable element is the five-step path a complaint follows.
export function HomePage({ lang }: { lang: Lang }) {
  return (
    <div lang={lang} className="flex flex-1 flex-col">
      <SiteHeader lang={lang} />

      <main className="mx-auto w-full max-w-6xl flex-1 px-6 pt-16 pb-24 md:pt-24">
        <h1
          className="enter max-w-[20ch] text-4xl leading-[1.08] font-light tracking-[-0.02em] text-balance md:text-[3.25rem]"
          style={enter(0, 12, 600)}
        >
          {t(lang, "home.title")}
        </h1>
        <p
          className="enter mt-6 max-w-[58ch] text-lg leading-relaxed text-pretty text-muted-foreground"
          style={enter(80, 8)}
        >
          {t(lang, "home.lead")}
        </p>

        <section
          aria-labelledby="steps-title"
          className="mt-16 rounded-lg border border-border bg-card p-6 shadow-[var(--card-shadow)] md:mt-20 md:p-8"
        >
          <h2 id="steps-title" className="text-lg font-medium">
            {t(lang, "home.stepsTitle")}
          </h2>
          <ol className="mt-8 grid gap-8 md:grid-cols-5 md:gap-6">
            {STEPS.map((n, i) => (
              <li
                key={n}
                style={enter(STEP_DELAYS_MS[i], n === 1 ? 8 : 6)}
                className="enter relative flex gap-4 after:absolute after:top-9 after:-bottom-7 after:left-4 after:w-px after:bg-border last:after:hidden md:flex-col md:gap-4 md:after:top-4 md:after:right-[-1rem] md:after:bottom-auto md:after:left-10 md:after:h-px md:after:w-auto"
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
