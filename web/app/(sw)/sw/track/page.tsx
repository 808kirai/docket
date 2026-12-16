import type { Metadata } from "next";
import { SiteHeader } from "../../../../components/site-header";
import { t } from "../../../../lib/i18n";
import { PAGE_TITLE } from "../../../../lib/ui/type";
import { TrackerForm } from "../../../(en)/track/tracker-form";

// The tracker is open to anyone with a reference and PIN. It is not indexed, not cached, and sends no referrer
// (next.config.ts sets the headers for /track and /sw/track).
export const metadata: Metadata = {
  title: t("sw", "track.title"),
  robots: { index: false, follow: false },
  referrer: "same-origin",
};

export default function TrackPage() {
  return (
    <>
      <SiteHeader lang="sw" />
      <main lang="sw" className="page grid flex-1 content-start gap-x-16 gap-y-10 pt-12 pb-24 md:pt-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="space-y-4">
          <h1 className={PAGE_TITLE}>{t("sw", "track.title")}</h1>
          <p className="max-w-[60ch] text-lg leading-relaxed text-foreground/80">{t("sw", "track.lead")}</p>
        </div>
        <div className="rounded-lg border border-border bg-card p-6 shadow-[var(--card-shadow)] md:p-8">
          <TrackerForm lang="sw" />
        </div>
      </main>
    </>
  );
}
