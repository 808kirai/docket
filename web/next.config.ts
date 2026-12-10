import type { NextConfig } from "next";
import { APP_SETTINGS } from "./lib/config/app-settings";

// The advocate's answer page is reached by a token in its address. Nothing on it may be cached,
// indexed, or handed to another site as a referrer (see lib/advocate-link/headers.ts).
export const ANSWER_PAGE_HEADERS = [
  { key: "Cache-Control", value: "no-store" },
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
];

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // The statement upload is a server action that carries a PDF: the limit is the product cap plus a margin
  // (APP_SETTINGS). Next's default is 1 MB.
  experimental: {
    serverActions: {
      bodySizeLimit: `${Math.ceil((APP_SETTINGS.statementMaxBytes + APP_SETTINGS.statementRequestMarginBytes) / (1024 * 1024))}mb`,
    },
  },
  // The legal-text corpus used by the suggestion panel is read from a file path, which the build cannot see on its own.
  // It is listed here so the deployed case pages carry it (lib/mandate/corpus-default.ts).
  outputFileTracingIncludes: {
    "/staff/cases/[id]": ["./lib/mandate/corpus/**/*"],
    "/sw/staff/cases/[id]": ["./lib/mandate/corpus/**/*"],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      { source: "/respond/:token", headers: ANSWER_PAGE_HEADERS },
      { source: "/sw/respond/:token", headers: ANSWER_PAGE_HEADERS },
      // The tracker takes a PIN: nothing cached, indexed or sent as a referrer.
      { source: "/track", headers: ANSWER_PAGE_HEADERS },
      { source: "/sw/track", headers: ANSWER_PAGE_HEADERS },
    ];
  },
};

export default nextConfig;
