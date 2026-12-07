import type { ReactNode } from "react";
import { formatKesCents } from "@/lib/advocate-link/money";
import { t, type Lang, type MessageKey } from "@/lib/i18n";
import type { LedgerSummary } from "@/lib/ledger/types";
import { directionKey } from "@/lib/officer/statement-review";
import { signedKesText, sourceTargetOf } from "@/lib/officer/money-view";

/** The money trail: the claim lines and the movements, every figure from ledgerSummary, each source linked. */
export function MoneyTrail({ lang, summary }: { lang: Lang; summary: LedgerSummary | null }) {
  const section = (body: ReactNode) => (
    <section aria-labelledby="money-trail-title" className="space-y-4 border-t pt-8">
      <h2 id="money-trail-title" className="text-xl font-light">{t(lang, "officer.money.title")}</h2>
      <p className="text-sm">{t(lang, "officer.money.lead")}</p>
      {body}
    </section>
  );
  if (!summary) return section(<p className="text-sm" role="status">{t(lang, "officer.money.unreadable")}</p>);
  if (summary.lines.length === 0 && summary.movements.length === 0) {
    return section(<p className="text-sm">{t(lang, "officer.money.empty")}</p>);
  }

  const source = (ref: string) => {
    const target = sourceTargetOf(ref);
    if (target.kind === "statement") {
      return (
        <a href={`#${target.anchor}`} className="underline underline-offset-4">
          {t(lang, "officer.money.source.statement").replace("{row}", String(target.rowNo))}
        </a>
      );
    }
    if (target.kind === "manual") {
      const who = t(lang, `officer.money.who.${target.by}` as MessageKey);
      return <span>{t(lang, "officer.money.source.manual").replace("{who}", who)}</span>;
    }
    return <span>{ref}</span>;
  };

  return section(
    <>
      {summary.possibleDuplicates.length > 0 ? (
        <p className="text-sm" role="status">{t(lang, "officer.money.flag.duplicate")}</p>
      ) : null}

      <div className="grid gap-6 sm:grid-cols-2">
        <div>
          <h3 className="text-base font-normal">{t(lang, "officer.money.claim.title")}</h3>
          <dl className="mt-2 space-y-1 text-sm">
            <div className="flex justify-between gap-4"><dt>{t(lang, "officer.money.claim.claimed")}</dt><dd className="tabular-nums">KSh {formatKesCents(summary.claim.claimedCents)}</dd></div>
            <div className="flex justify-between gap-4"><dt>{t(lang, "officer.money.claim.admitted")}</dt><dd className="tabular-nums">KSh {formatKesCents(summary.claim.admittedCents)}</dd></div>
            <div className="flex justify-between gap-4"><dt>{t(lang, "officer.money.claim.disputed")}</dt><dd className="tabular-nums">KSh {formatKesCents(summary.claim.disputedCents)}</dd></div>
            <div className="flex justify-between gap-4"><dt>{t(lang, "officer.money.claim.unanswered")}</dt><dd className="tabular-nums">KSh {formatKesCents(summary.claim.unansweredCents)}</dd></div>
          </dl>
        </div>
        <div>
          <h3 className="text-base font-normal">{t(lang, "officer.money.trail.title")}</h3>
          <dl className="mt-2 space-y-1 text-sm">
            <div className="flex justify-between gap-4"><dt>{t(lang, "officer.money.trail.in")}</dt><dd className="tabular-nums">{signedKesText(summary.trail.inCents)}</dd></div>
            <div className="flex justify-between gap-4"><dt>{t(lang, "officer.money.trail.out")}</dt><dd className="tabular-nums">{signedKesText(summary.trail.outCents)}</dd></div>
            <div className="flex justify-between gap-4"><dt>{t(lang, "officer.money.trail.net")}</dt><dd className="tabular-nums">{signedKesText(summary.trail.netHeldCents)}</dd></div>
          </dl>
        </div>
      </div>

      <div className="overflow-x-auto">
        <h3 className="mb-2 text-base font-normal">{t(lang, "officer.money.lines.title")}</h3>
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b">
              <th className="py-2 pr-3 font-normal">{t(lang, "officer.money.lines.col.line")}</th>
              <th className="py-2 pr-3 font-normal">{t(lang, "officer.money.lines.col.amount")}</th>
              <th className="py-2 pr-3 font-normal">{t(lang, "officer.money.lines.col.answer")}</th>
              <th className="py-2 pr-3 font-normal">{t(lang, "officer.money.lines.col.source")}</th>
            </tr>
          </thead>
          <tbody>
            {summary.lines.map((line) => (
              <tr key={line.id} className="border-b align-top">
                <td className="py-2 pr-3">{line.description}</td>
                <td className="py-2 pr-3 tabular-nums">KSh {formatKesCents(line.totals.totalCents)}</td>
                <td className="py-2 pr-3">{t(lang, `officer.money.status.${line.status}` as MessageKey)}</td>
                <td className="py-2 pr-3">{source(line.sourceRef)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="overflow-x-auto">
        <h3 className="mb-2 text-base font-normal">{t(lang, "officer.money.movements.title")}</h3>
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b">
              <th className="py-2 pr-3 font-normal">{t(lang, "officer.money.movements.col.date")}</th>
              <th className="py-2 pr-3 font-normal">{t(lang, "officer.money.movements.col.direction")}</th>
              <th className="py-2 pr-3 font-normal">{t(lang, "officer.money.movements.col.amount")}</th>
              <th className="py-2 pr-3 font-normal">{t(lang, "officer.money.movements.col.source")}</th>
            </tr>
          </thead>
          <tbody>
            {summary.movements.map((movement) => (
              <tr key={movement.id} className="border-b align-top">
                <td className="py-2 pr-3 tabular-nums">{movement.occurredOn}</td>
                <td className="py-2 pr-3">{t(lang, directionKey(movement.direction))}</td>
                <td className="py-2 pr-3 tabular-nums">KSh {formatKesCents(movement.amountCents)}</td>
                <td className="py-2 pr-3">{source(movement.sourceRef)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>,
  );
}
