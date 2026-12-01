import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { piiSpans, redact } from "./redact";
import type { RedactOptions } from "./redact";

// Recall and precision of the redactor on invented texts of the kinds WP7 and WP8 will send to a
// model: M-Pesa SMS, bank narrations, e-mails, complaint letters, Kiswahili, Sheng chat, form
// fields, advocates' replies, identifier layouts, and a pool of clean text.
//
//   eval/data/redaction-recall-dev.jsonl      the cases the redactor is fixed against. Misses are
//                                             listed per case (RECALL_DETAILS=1 to print them).
//   eval/data/redaction-recall-holdout.jsonl  written in the same sitting as the dev cases, before
//                                             the redactor was run on either. Never fixed against:
//                                             only grand totals are printed, never a case.
//
// One author wrote the cases and the redactor, so these numbers do not prove the 0.99 target; the
// independent set (eval/data/redaction.jsonl) is what does.
//
// A case: { id, class, text, pii: [strings that must not survive], keep: [strings that must stay] }.
// A string is "fully" covered when every non-blank character of every place it occurs is inside a
// redacted span, "partly" when some are, "missed" when none are. A clean case (no pii) must come
// out exactly as it went in.

interface Case {
  id: string;
  class: string;
  text: string;
  pii: string[];
  keep?: string[];
}
type Kind = "name" | "number" | "email";
type Verdict = "full" | "partly" | "missed";

const load = (file: string): Case[] =>
  readFileSync(new URL(`../../eval/data/${file}`, import.meta.url), "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as Case);

export const kindOf = (s: string): Kind =>
  s.includes("@") ? "email" : s.replace(/\D/g, "").length >= 6 ? "number" : "name";

function occurrences(text: string, s: string): [number, number][] {
  const out: [number, number][] = [];
  for (let at = text.indexOf(s); at >= 0; at = text.indexOf(s, at + s.length)) out.push([at, at + s.length]);
  return out;
}

/** The share of an occurrence's non-blank characters that fall inside a redacted span. */
function covered(text: string, spans: { start: number; end: number }[], [a, b]: [number, number]): number {
  let total = 0;
  let inside = 0;
  for (let k = a; k < b; k++) {
    if (/\s/.test(text[k])) continue;
    total++;
    if (spans.some((s) => k >= s.start && k < s.end)) inside++;
  }
  return total === 0 ? 1 : inside / total;
}

function verdictOf(text: string, spans: { start: number; end: number }[], s: string): Verdict {
  const shares = occurrences(text, s).map((o) => covered(text, spans, o));
  if (shares.every((c) => c === 1)) return "full";
  if (shares.every((c) => c === 0)) return "missed";
  return "partly";
}

interface Tally {
  full: number;
  partly: number;
  missed: number;
}
interface Score {
  byKind: Record<Kind, Tally>;
  byClass: Record<string, Record<Kind, Tally>>;
  keepBroken: number;
  keepTotal: number;
  cleanTouched: number;
  cleanTotal: number;
  misses: string[];
}

const blank = (): Record<Kind, Tally> => ({
  name: { full: 0, partly: 0, missed: 0 },
  number: { full: 0, partly: 0, missed: 0 },
  email: { full: 0, partly: 0, missed: 0 },
});

export function score(cases: Case[], options: RedactOptions = {}): Score {
  const result: Score = { byKind: blank(), byClass: {}, keepBroken: 0, keepTotal: 0, cleanTouched: 0, cleanTotal: 0, misses: [] };
  for (const c of cases) {
    const spans = piiSpans(c.text, options);
    const classTally = (result.byClass[c.class] ??= blank());
    for (const s of c.pii) {
      const v = verdictOf(c.text, spans, s);
      result.byKind[kindOf(s)][v]++;
      classTally[kindOf(s)][v]++;
      if (v !== "full") result.misses.push(`${c.id} [${v}] ${JSON.stringify(s)}  <- ${JSON.stringify(redact(c.text, options).text)}`);
    }
    for (const s of c.keep ?? []) {
      result.keepTotal++;
      if (occurrences(c.text, s).some((o) => covered(c.text, spans, o) > 0)) {
        result.keepBroken++;
        result.misses.push(`${c.id} [keep broken] ${JSON.stringify(s)}`);
      }
    }
    if (c.pii.length === 0) {
      result.cleanTotal++;
      if (redact(c.text, options).text !== c.text) {
        result.cleanTouched++;
        result.misses.push(`${c.id} [clean touched] -> ${JSON.stringify(redact(c.text, options).text)}`);
      }
    }
  }
  return result;
}

const sum = (t: Record<Kind, Tally>): Tally => ({
  full: t.name.full + t.number.full + t.email.full,
  partly: t.name.partly + t.number.partly + t.email.partly,
  missed: t.name.missed + t.number.missed + t.email.missed,
});
const line = (label: string, t: Tally) => {
  const n = t.full + t.partly + t.missed;
  return `${label.padEnd(18)} ${String(t.full).padStart(3)} full, ${String(t.partly).padStart(2)} partly, ${String(t.missed).padStart(2)} missed of ${String(n).padStart(3)}  recall ${(n ? t.full / n : 1).toFixed(2)}`;
};

const dev = load("redaction-recall-dev.jsonl");
const holdout = load("redaction-recall-holdout.jsonl");

describe("the case tables are well formed", () => {
  it.each([["dev", dev], ["holdout", holdout]] as const)("%s: every label is in its text, ids are unique", (_name, cases) => {
    const ids = new Set<string>();
    for (const c of cases) {
      expect(ids.has(c.id), `duplicate id ${c.id}`).toBe(false);
      ids.add(c.id);
      for (const s of c.pii) expect(c.text.includes(s), `${c.id}: ${JSON.stringify(s)} is not in the text`).toBe(true);
      for (const s of c.keep ?? []) expect(c.text.includes(s), `${c.id}: keep ${JSON.stringify(s)} is not in the text`).toBe(true);
    }
  });

  it("dev and holdout share no text", () => {
    const texts = new Set(dev.map((c) => c.text));
    for (const c of holdout) expect(texts.has(c.text), c.id).toBe(false);
  });

  it("every class is in both tables", () => {
    const classes = (cases: Case[]) => [...new Set(cases.map((c) => c.class))].sort();
    expect(classes(holdout)).toEqual(classes(dev));
  });
});

describe("recall report", () => {
  it("prints recall per class on the dev table, and grand totals on the holdout", () => {
    const d = score(dev);
    const h = score(holdout);
    const rows = [
      "",
      "DEV (per class)",
      ...Object.entries(d.byClass)
        .filter(([c]) => c !== "clean")
        .map(([c, t]) => line(c, sum(t))),
      line("dev, names", d.byKind.name),
      line("dev, numbers", d.byKind.number),
      line("dev, e-mails", d.byKind.email),
      line("dev, all", sum(d.byKind)),
      `dev keep broken ${d.keepBroken}/${d.keepTotal}; clean touched ${d.cleanTouched}/${d.cleanTotal}`,
      "",
      "HOLDOUT (grand totals only)",
      line("holdout, names", h.byKind.name),
      line("holdout, numbers", h.byKind.number),
      line("holdout, e-mails", h.byKind.email),
      line("holdout, all", sum(h.byKind)),
      `holdout keep broken ${h.keepBroken}/${h.keepTotal}; clean touched ${h.cleanTouched}/${h.cleanTotal}`,
    ];
    const ds = score(dev, { strict: true });
    const hs = score(holdout, { strict: true });
    rows.push(
      "",
      "STRICT MODE (recall and precision: dev; holdout totals)",
      line("dev, names", ds.byKind.name),
      line("dev, all", sum(ds.byKind)),
      `dev keep broken ${ds.keepBroken}/${ds.keepTotal}; clean touched ${ds.cleanTouched}/${ds.cleanTotal}`,
      line("holdout, names", hs.byKind.name),
      line("holdout, all", sum(hs.byKind)),
      `holdout keep broken ${hs.keepBroken}/${hs.keepTotal}; clean touched ${hs.cleanTouched}/${hs.cleanTotal}`,
    );
    if (process.env.RECALL_DETAILS) rows.push("", "DEV misses:", ...d.misses, "", "DEV misses, strict:", ...ds.misses);
    console.log(rows.join("\n"));

    // A ratchet: these only go up. The holdout is checked by totals, and a failure prints totals only.
    const recall = (t: Tally) => (t.full + t.partly + t.missed === 0 ? 1 : t.full / (t.full + t.partly + t.missed));
    expect(recall(d.byKind.name), "dev names").toBeGreaterThanOrEqual(0.99);
    expect(recall(d.byKind.number), "dev numbers").toBe(1);
    expect(recall(d.byKind.email), "dev e-mails").toBe(1);
    expect([d.keepBroken, d.cleanTouched], "dev keep broken, clean touched").toEqual([0, 0]);
    expect(recall(h.byKind.name), "holdout names").toBeGreaterThanOrEqual(0.95);
    expect(recall(h.byKind.number), "holdout numbers").toBeGreaterThanOrEqual(0.98);
    expect(h.keepBroken, "holdout keep broken").toBe(0);
    expect(h.cleanTouched, "holdout clean touched").toBeLessThanOrEqual(1);
    expect(recall(ds.byKind.name), "strict dev names").toBeGreaterThanOrEqual(0.99);
    expect(recall(hs.byKind.name), "strict holdout names").toBeGreaterThanOrEqual(0.98);
    expect(ds.cleanTouched, "strict dev clean touched").toBeLessThanOrEqual(2);
    expect(d.byKind.name.full + d.byKind.name.partly + d.byKind.name.missed).toBeGreaterThan(50);
  });
});
