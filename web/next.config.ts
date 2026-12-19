import type { NextConfig } from "next";
import { APP_SETTINGS } from "./lib/config/app-settings";
import { contentSecurityPolicy } from "./lib/config/csp";

// The advocate's answer page is reached by a token in its address. Nothing on it may be cached,
// indexed, or handed to another site as a referrer (see lib/advocate-link/headers.ts).
export const ANSWER_PAGE_HEADERS = [
  { key: "Cache-Control", value: "no-store" },
  { key: "Referrer-Policy", value: "same-origin" },
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
];

// Every page and API answer: never shown inside another site's frame, scripts, styles, images and requests from
// this site only (lib/config/csp.ts), file types never guessed, and no access to the camera, microphone, location,
// payments or USB. Referrer and cache rules stay per page (above and below).
export const SECURITY_HEADERS = [
  { key: "X-Frame-Options", value: "DENY" },
  {
    key: "Content-Security-Policy",
    value: contentSecurityPolicy({
      dev: process.env.NODE_ENV === "development",
      preview: process.env.VERCEL_ENV === "preview",
    }),
  },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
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
      { source: "/:path*", headers: SECURITY_HEADERS },
      { source: "/respond/:token", headers: ANSWER_PAGE_HEADERS },
      { source: "/sw/respond/:token", headers: ANSWER_PAGE_HEADERS },
      // The tracker takes a PIN: nothing cached, indexed or sent as a referrer.
      { source: "/track", headers: ANSWER_PAGE_HEADERS },
      { source: "/sw/track", headers: ANSWER_PAGE_HEADERS },
    ];
  },
};

export default nextConfig;
