import type { MetadataRoute } from "next";

// The demo is not for search engines: every crawler is asked to stay out. Pages also carry noindex (see the headers in
// next.config.ts and the staff metadata), so this is a second, public statement of the same thing.
export default function robots(): MetadataRoute.Robots {
  return { rules: [{ userAgent: "*", disallow: "/" }] };
}
