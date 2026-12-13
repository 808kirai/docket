import { t, type Lang, type MessageKey } from "../lib/i18n";
import type { SuggestionDetail } from "../lib/officer/suggestion-detail";

// What the assistant said besides the route, so the officer can judge it: its reasons, the text it quotes (with where
// it comes from), and the facts it says are missing. A suggestion only. The text is the stored redacted answer, so
// names show as placeholders such as [PERSON_1].
export function SuggestionDetailView({ lang, detail }: { lang: Lang; detail: SuggestionDetail }) {
  const k = (key: string) => t(lang, key as MessageKey);
  return (
    <div className="space-y-3 text-sm">
      {detail.reasons.length > 0 ? (
        <div>
          <h3 className="font-medium">{k("officer.suggestion.reasons")}</h3>
          <ul className="mt-1 list-disc pl-5">
            {detail.reasons.map((reason, i) => <li key={i}>{reason}</li>)}
          </ul>
        </div>
      ) : null}
      {detail.citations.length > 0 ? (
        <div>
          <h3 className="font-medium">{k("officer.suggestion.quotes")}</h3>
          <ul className="mt-1 space-y-2">
            {detail.citations.map((citation, i) => (
              <li key={i}>
                <blockquote className="border-l-2 pl-3">{citation.quote}</blockquote>
                <p className="text-muted-foreground">{k("officer.suggestion.source")}: {citation.chunkId}</p>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {detail.missingFacts.length > 0 ? (
        <div>
          <h3 className="font-medium">{k("officer.suggestion.missing")}</h3>
          <ul className="mt-1 list-disc pl-5">
            {detail.missingFacts.map((fact, i) => <li key={i}>{fact}</li>)}
          </ul>
        </div>
      ) : null}
      <p>{k("officer.suggestion.confidence")}: {k(`officer.suggestion.confidence.${detail.confidence}`)}</p>
      <p className="text-muted-foreground">{k("officer.suggestion.placeholders")}</p>
    </div>
  );
}
