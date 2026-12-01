// Pages an officer opens by hand to check an advocate. We never search them, scrape them or fill them in.
// Each URL was read from the official site on 2026-12-01 and is cited here. A URL not in this file was
// not found on an official page: do not add one from memory or from a blog.
import type { ManualLink } from './types';

/**
 * The Law Society of Kenya's advocate search.
 * Found on: https://lsk.or.ke (home page), the link labelled "Search Advocate", href https://online.lsk.or.ke
 * Also named by the Judiciary: https://judiciary.go.ke/advocates/ says "The Law Society of Kenya has a
 * web page (https://online.lsk.or.ke/) where you check whether your advocate is duly admitted and has
 * taken an annual Practicing Certificate."
 * Not confirmed: the portal's page showed only its title ("Law Society of Kenya - Member Portal") when
 * read, so what the search shows is not confirmed. Open it in a browser before relying on it.
 */
export const LSK_SEARCH_URL = 'https://online.lsk.or.ke/';

/**
 * The Judiciary's Advocates page: how admission and annual practising certificates work, and where the
 * Judiciary's own advocate system is.
 * Found on: https://judiciary.go.ke/ (home page), the link labelled "Advocates", href https://judiciary.go.ke/advocates/
 * Not shipped: a certificate-check address on jams.court.go.ke appeared only in a machine summary of
 * that page, not in the text read, and it did not load. Add it only after a person has opened it.
 */
export const JUDICIARY_ADVOCATES_URL = 'https://judiciary.go.ke/advocates/';

export const MANUAL_LINKS = {
  lsk_manual: [{ labelKey: 'verification.link.lsk', url: LSK_SEARCH_URL }],
  judiciary_manual: [{ labelKey: 'verification.link.judiciary', url: JUDICIARY_ADVOCATES_URL }],
} as const satisfies Record<'lsk_manual' | 'judiciary_manual', readonly ManualLink[]>;
