import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { piiSpans } from "./redact";

// Scores the redactor on eval/data/redaction.jsonl: "100 texts with planted PII", with "character
// spans of every planted item" (docs/plan.md, Evaluation). Pass bars: PII recall 0.99 or more
// (missed PII is the costly error), precision 0.90 or more.
//
// That file is written by the eval-data generator, by a different author from the redactor on
// purpose, so the texts and the rules are not tuned to each other. Until it exists this test is
// SKIPPED, and the 0.99 recall is UNPROVEN. The unit and property tests next to this file use
// invented cases of their own; they do not prove the number.
//
// Line format expected: {"text": "...", "spans": [{"start": 0, "end": 5, ...}, ...]} where start
// and end are character offsets (end exclusive). A "pii" or "planted" key is accepted instead of
// "spans", and a span may be [start, end]. Any other shape fails with a message, never passes.

const file = fileURLToPath(new URL("../../eval/data/redaction.jsonl", import.meta.url));
const present = existsSync(file);

if (!present) {
  console.warn(
    "redact.eval.test: eval/data/redaction.jsonl not found. PII recall (target 0.99) is UNPROVEN until the eval-data generator writes it.",
  );
}

interface Planted {
  start: number;
  end: number;
}
interface Item {
  text: string;
  planted: Planted[];
}

function parseSpan(raw: unknown, line: number): Planted {
  if (Array.isArray(raw) && typeof raw[0] === "number" && typeof raw[1] === "number") {
    return { start: raw[0], end: raw[1] };
  }
  const o = raw as { start?: unknown; end?: unknown } | null;
  if (o && typeof o.start === "number" && typeof o.end === "number") return { start: o.start, end: o.end };
  throw new Error(`redaction.jsonl line ${line}: a span is neither {start, end} nor [start, end]`);
}

function load(): Item[] {
  return readFileSync(file, "utf8")
    .split(/\r?\n/)
    .filter((l) => l.trim() !== "")
    .map((l, i) => {
      const row = JSON.parse(l) as Record<string, unknown>;
      const raw = row.spans ?? row.pii ?? row.planted;
      if (typeof row.text !== "string" || !Array.isArray(raw)) {
        throw new Error(`redaction.jsonl line ${i + 1}: expected "text" and a list of "spans"`);
      }
      return { text: row.text, planted: raw.map((s) => parseSpan(s, i + 1)) };
    });
}

describe.skipIf(!present)("redactor on eval/data/redaction.jsonl", () => {
  it("has PII recall of 0.99 or more and precision of 0.90 or more", () => {
    const items = load();
    expect(items.length).toBeGreaterThan(0);
    let planted = 0;
    let covered = 0;
    let found = 0;
    let correct = 0;
    for (const item of items) {
      const spans = piiSpans(item.text);
      for (const p of item.planted) {
        planted++;
        let ok = true;
        for (let k = p.start; k < p.end && ok; k++) {
          ok = spans.some((s) => s.start <= k && k < s.end);
        }
        if (ok) covered++;
      }
      for (const s of spans) {
        found++;
        if (item.planted.some((p) => s.start < p.end && p.start < s.end)) correct++;
      }
    }
    const recall = covered / planted;
    const precision = found === 0 ? 1 : correct / found;
    console.log(`redaction eval: recall ${recall.toFixed(3)} (${covered}/${planted}), precision ${precision.toFixed(3)} (${correct}/${found})`);
    expect(recall).toBeGreaterThanOrEqual(0.99);
    expect(precision).toBeGreaterThanOrEqual(0.9);
  });
});
