import { t, type Lang } from "../lib/i18n";
import type { CaseSection } from "../lib/officer/data";

/**
 * The line a case-page section shows when its read failed. An empty section that loaded shows nothing, so an
 * empty list is never mistaken for a failed read (a failed deadlines read could hide an overdue answer).
 */
export function UnreadableLine({ lang, unreadable, section }: { lang: Lang; unreadable: readonly CaseSection[]; section: CaseSection }) {
  if (!unreadable.includes(section)) return null;
  return <p role="alert" className="mt-2 text-sm">{t(lang, "officer.case.section_unreadable")}</p>;
}
