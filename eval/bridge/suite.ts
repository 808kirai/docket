// The eval bridge: runs one suite over one dataset file and prints the per-item results as JSON on stdout.
// eval/run.py calls it once per repeat. It runs under tsx from web/, so the web tsconfig applies:
//   cd web && npx tsx ../eval/bridge/suite.ts <suite> <dataset file> <corpus dir>
// It scores nothing itself: run.py turns these per-item results into the metrics. Nothing here logs a text.
import { appendFileSync, readFileSync } from 'node:fs';
import type { LlmDeps } from '../../web/lib/llm';
import { pacedFetch } from '../../web/lib/paced-fetch';
import { piiSpans } from '../../web/lib/redact';
import { checklistFor, type Answers } from '../../web/lib/checklist/checklist';
import { parseDevSet, predicted, runMandateEval } from '../../web/lib/mandate/eval';
import { readCorpusFiles } from '../../web/lib/mandate/corpus-files';
import { PROMPT_VERSION } from '../../web/lib/mandate/suggest';

interface RedactionRow { id: string; text: string; spans: { start: number; end: number; kind: string; text: string }[]; tags: string[] }
interface ChecklistRow { id: string; answers: Answers; expected: string[] }

function rows<T>(path: string): T[] {
  return readFileSync(path, 'utf8').split('\n').filter((line) => line.trim().length > 0).map((line) => JSON.parse(line) as T);
}

/** One redaction item. A gold span is found when every non-blank character of it is redacted (the rule of redact.dev-score.test.ts). */
function redaction(row: RedactionRow) {
  const predictedSpans = piiSpans(row.text);
  const falseAlarms = predictedSpans.filter((p) => !row.spans.some((g) => p.start < g.end && g.start < p.end)).length;
  const gold = row.spans.map((g) => {
    let total = 0;
    let inside = 0;
    for (let k = g.start; k < g.end; k++) {
      if (/\s/.test(row.text[k]!)) continue;
      total++;
      if (predictedSpans.some((s) => k >= s.start && k < s.end)) inside++;
    }
    return { kind: g.kind, found: total > 0 && inside === total };
  });
  return { id: row.id, predicted: predictedSpans.length, falseAlarms, gold };
}

/** One checklist item: the documents the case needs, against the documents the dev set says it should be missing. */
function checklist(row: ChecklistRow) {
  const required = checklistFor(row.answers).map((item) => item.id).sort();
  return { id: row.id, gold: [...row.expected].sort(), predicted: required };
}

/**
 * Opt-in pacing for a key with a small daily allowance (LLM_MIN_INTERVAL_MS: the least milliseconds between two calls).
 * Off when unset. The first 429 stops the run at once, naming the quota (ids and numbers, never a message). When
 * LLM_REQUEST_LOG names a file, the number of calls is appended to it: run.py shows stderr only on a failure.
 */
function llmDeps(): { deps: LlmDeps; finish: () => void } {
  const interval = Number(process.env.LLM_MIN_INTERVAL_MS ?? '0');
  if (!Number.isFinite(interval) || interval <= 0) return { deps: {}, finish: () => {} };
  const fetchImpl = pacedFetch({
    fetchImpl: (input, init) => fetch(input, init),
    minIntervalMs: interval,
    onRateLimit: (description) => {
      logRequests(fetchImpl.requests());
      process.stderr.write(`bridge: stopped on the first 429 after ${fetchImpl.requests()} calls: ${description}\n`);
      process.exit(2);
    },
  });
  return { deps: { fetchImpl }, finish: () => logRequests(fetchImpl.requests()) };
}

function logRequests(count: number) {
  const file = process.env.LLM_REQUEST_LOG;
  if (file) appendFileSync(file, `${count}\n`);
}

async function mandate(path: string, corpusDir: string) {
  const items = parseDevSet(readFileSync(path, 'utf8'));
  const corpus = readCorpusFiles(corpusDir, { production: true });
  const { deps, finish } = llmDeps();
  const outcomes = await runMandateEval(items, corpus, deps);
  finish();
  return outcomes.map(({ item, result }) => {
    const p = predicted(result);
    return {
      id: item.id,
      lang: item.lang,
      gold: item.suggestedRoute ?? 'both_options',
      predicted: p === null ? 'both_options' : p,
      status: result.status,
      // Why an answer was not shown, as a code and never a text: run.py counts these (discard_reasons).
      ...(result.status === 'discarded' ? { reason: result.reason } : {}),
      ...(result.status === 'needs_human' ? { reason: `needs_human:${result.why}` } : {}),
    };
  });
}

async function main() {
  const [suite, dataset, corpusDir] = process.argv.slice(2);
  if (!suite || !dataset) throw new Error('usage: suite.ts <suite> <dataset> [corpus dir]');
  let items: unknown[];
  let meta: Record<string, string> = {};
  if (suite === 'redaction') items = rows<RedactionRow>(dataset).map(redaction);
  else if (suite === 'checklist-dev') items = rows<ChecklistRow>(dataset).map(checklist);
  else if (suite === 'mandate-dev') {
    if (!corpusDir) throw new Error('mandate-dev needs the corpus directory');
    items = await mandate(dataset, corpusDir);
    const provider = process.env.LLM_PROVIDER ?? 'none';
    meta = { prompt_version: PROMPT_VERSION, provider, model: process.env[`${provider.toUpperCase()}_MODEL`] ?? 'unset' };
  } else throw new Error(`unknown suite: ${suite}`);
  process.stdout.write(JSON.stringify({ suite, meta, items }));
}

main().catch((error: unknown) => {
  // Only the message is printed, never a text or a key. The runner shows it and stops.
  process.stderr.write(`bridge: ${error instanceof Error ? error.message : 'failed'}\n`);
  process.exit(1);
});
