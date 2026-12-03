import { it } from "vitest";
import { readFileSync } from "node:fs";
import { piiSpans } from "./redact";

// Dev score on eval/data/redaction-dev.jsonl (the set we tune on). A gold span counts as found when
// every non-blank character of it is inside a redacted span. A predicted span is a false alarm when
// it overlaps no gold span. Prints counts; asserts nothing. Run with DEV_SCORE=1.
interface Gold { id: string; text: string; spans: { start: number; end: number; kind: string; text: string }[]; tags: string[] }
const rows: Gold[] = readFileSync(new URL(process.env.DEV_FILE ?? "../../eval/data/redaction-dev.jsonl", import.meta.url), "utf8")
  .split("\n").filter(Boolean).map((l) => JSON.parse(l));

it("dev score", () => {
  const tally: Record<string, { found: number; total: number }> = {};
  let predicted = 0;
  let falseAlarms = 0;
  const misses: string[] = [];
  for (const row of rows) {
    const spans = piiSpans(row.text);
    predicted += spans.length;
    for (const p of spans) {
      if (!row.spans.some((g) => p.start < g.end && g.start < p.end)) {
        falseAlarms++;
        misses.push(`FALSE ${row.id} ${JSON.stringify(row.text.slice(p.start, p.end))} (${p.kind})`);
      }
    }
    for (const g of row.spans) {
      const t = (tally[g.kind] ??= { found: 0, total: 0 });
      t.total++;
      let total = 0, inside = 0;
      for (let k = g.start; k < g.end; k++) {
        if (/\s/.test(row.text[k])) continue;
        total++;
        if (spans.some((s) => k >= s.start && k < s.end)) inside++;
      }
      if (total > 0 && inside === total) t.found++;
      else misses.push(`MISS ${row.id} [${g.kind}] ${JSON.stringify(g.text)} ${inside}/${total} ${row.tags.join(",")}`);
    }
  }
  const all = Object.values(tally).reduce((a, t) => ({ found: a.found + t.found, total: a.total + t.total }), { found: 0, total: 0 });
  const lines = [
    ...Object.entries(tally).map(([k, t]) => `${k.padEnd(10)} ${t.found}/${t.total}`),
    `ALL        ${all.found}/${all.total}  recall ${(all.found / all.total).toFixed(3)}`,
    `precision  ${(1 - falseAlarms / Math.max(1, predicted)).toFixed(3)} (${falseAlarms} false alarms of ${predicted} predicted)`,
  ];
  if (process.env.DEV_SCORE) console.log(lines.join("\n") + "\n" + misses.join("\n"));
});
