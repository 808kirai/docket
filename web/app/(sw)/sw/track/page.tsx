import type { Metadata } from "next";
import { SiteHeader } from "../../../../components/site-header";
import { t } from "../../../../lib/i18n";
import { TrackerForm } from "../../../(en)/track/tracker-form";

// The tracker is open to anyone with a reference and PIN. It is not indexed, not cached, and sends no referrer
// (next.config.ts sets the headers for /track and /sw/track).
export const metadata: Metadata = {
  title: t("sw", "track.title"),
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function TrackPage() {
  return (
    <>
      <SiteHeader lang="sw" />
    <main lang="sw" className="mx-auto w-full max-w-md flex-1 space-y-8 px-6 pt-12 pb-24">
      <h1 className="text-3xl leading-[1.12] font-light tracking-[-0.02em]">{t("sw", "track.title")}</h1>
      <p className="text-sm">{t("sw", "track.lead")}</p>
      <TrackerForm lang="sw" />
    </main>
    </>
  );
}
