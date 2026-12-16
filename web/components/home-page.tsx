import type { CSSProperties } from "react";
import Link from "next/link";
import { SiteHeader } from "./site-header";
import { t, type Lang, type MessageKey } from "../lib/i18n";
import { buttonVariants } from "./ui/button";
import { SECTION_TITLE } from "../lib/ui/type";

// The two things a visitor came for: to make a complaint, and to check one. Paths per language.
export const HOME_ACTIONS: Record<Lang, { complaint: string; track: string }> = {
  en: { complaint: "/intake", track: "/track" },
  sw: { complaint: "/sw/intake", track: "/sw/track" },
};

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
// On a wide screen the headline and the two actions take the left half and the steps run down the right.
export function HomePage({ lang }: { lang: Lang }) {
  return (
    <div lang={lang} className="flex flex-1 flex-col">
      <SiteHeader lang={lang} />

      <main className="page grid flex-1 content-start gap-x-16 gap-y-14 pt-12 pb-24 md:pt-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:pt-20 xl:gap-x-24">
        <div>
          <h1
            className="enter text-4xl leading-[1.05] font-semibold tracking-[-0.03em] text-balance md:text-5xl xl:text-6xl"
            style={enter(0, 12, 600)}
          >
            {t(lang, "home.title")}
          </h1>
          <p
            className="enter mt-6 max-w-[60ch] text-lg leading-relaxed text-pretty text-foreground/80 md:text-xl"
            style={enter(80, 8)}
          >
            {t(lang, "home.lead")}
          </p>
          <div className="enter mt-10 grid gap-3 sm:flex sm:flex-wrap" style={enter(120, 6)}>
            <Link href={HOME_ACTIONS[lang].complaint} className={buttonVariants({ size: "lg" })}>
              {t(lang, "home.action.complaint")}
            </Link>
            <Link href={HOME_ACTIONS[lang].track} className={buttonVariants({ variant: "outline", size: "lg" })}>
              {t(lang, "home.action.track")}
            </Link>
          </div>
        </div>

        <section
          aria-labelledby="steps-title"
          className="self-start rounded-lg border border-border bg-card p-6 shadow-[var(--card-shadow)] md:p-8"
        >
          <h2 id="steps-title" className={SECTION_TITLE}>
            {t(lang, "home.stepsTitle")}
          </h2>
          <ol className="mt-8 grid gap-7">
            {STEPS.map((n, i) => (
              <li
                key={n}
                style={enter(STEP_DELAYS_MS[i], n === 1 ? 8 : 6)}
                className="enter relative flex gap-4 after:absolute after:top-10 after:-bottom-6 after:left-[1.125rem] after:w-px after:bg-border last:after:hidden"
              >
                <span
                  aria-hidden="true"
                  className={`relative z-10 flex size-9 shrink-0 items-center justify-center rounded-full border text-sm font-semibold tabular-nums ${
                    n === 1
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-slate/40 bg-card"
                  }`}
                >
                  {n}
                </span>
                <div className="pt-1.5">
                  <h3 className="font-semibold">{t(lang, `home.step${n}.title` as MessageKey)}</h3>
                  <p className="mt-1 leading-relaxed text-muted-foreground">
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
