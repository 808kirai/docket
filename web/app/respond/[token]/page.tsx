import type { Metadata } from "next";
import { RespondPage } from "@/components/respond-page";
import { loadRespondPage, type RespondPage as Page } from "@/lib/advocate-link/page-data";
import { linkServices } from "@/lib/advocate-link/server";
import { t } from "@/lib/i18n";

// The link is the only key. Never cached, never indexed, and the referrer is not sent to other sites.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: t("en", "respond.title"),
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function RespondPageRoute({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ done?: string; error?: string }>;
}) {
  const { token } = await params;
  const query = await searchParams;
  let data: Page | null;
  try {
    const { rest, config } = linkServices();
    data = await loadRespondPage(rest, config, token);
  } catch {
    data = null;
  }
  return (
    <RespondPage
      lang="en"
      token={token}
      data={data}
      done={query.done === "1"}
      error={query.error ?? null}
    />
  );
}
