// The evidence the complaint still needs, shown on the officer's case page. Only missing items are named.
// Wording: "missing" for an item the checklist asks for and no upload yet satisfies. Nothing here decides a case.
import { t, type Lang, type MessageKey } from "@/lib/i18n";
import type { EvidenceView } from "@/lib/officer/evidence";

export function EvidencePanel({ lang, view }: { lang: Lang; view: EvidenceView }) {
  return (
    <section>
      <h2 className="text-xl leading-snug font-semibold tracking-[-0.01em]">{t(lang, "officer.evidence.title" as MessageKey)}</h2>
      {view.missing.length === 0 ? (
        <p className="mt-4 text-sm">{t(lang, "officer.evidence.none" as MessageKey)}</p>
      ) : (
        <ul className="mt-4 space-y-2 text-sm">
          {view.missing.map((item) => (
            <li key={item.id}>
              {t(lang, "checklist.missing" as MessageKey)}: {t(lang, item.labelKey as MessageKey)}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
