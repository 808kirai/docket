import { t, type Lang } from "../lib/i18n";

/** The title of the saved-complaint notice. A heading under the "Save your complaint" section, so screen readers find it. */
export function SavedHeading({ lang }: { lang: Lang }) {
  return <h3 className="font-medium">{t(lang, "intake.savedHeading")}</h3>;
}
