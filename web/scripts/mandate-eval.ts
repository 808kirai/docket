// Runs the mandate assistant over eval/data/mandate-dev.jsonl and prints the route accuracy.
// Run from the repository root, with the db package's tsx:
//   db/node_modules/.bin/tsx web/scripts/mandate-eval.ts
// The labels are drafted by the model and not checked by a person, and the corpus is the FIXTURE
// until the real texts are added. So every number printed is UNVERIFIED.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadCorpus } from '../lib/mandate/corpus';
import { FIXTURE_MANIFEST, FIXTURE_SOURCES } from '../lib/mandate/fixture-corpus';
import { parseDevSet, runMandateEval, scoreMandate } from '../lib/mandate/eval';

async function main(): Promise<void> {
  const file = resolve(process.cwd(), 'eval/data/mandate-dev.jsonl');
  const items = parseDevSet(readFileSync(file, 'utf8'));
  const corpus = loadCorpus(FIXTURE_MANIFEST, FIXTURE_SOURCES, { production: false });

  const outcomes = await runMandateEval(items, corpus, {});
  const score = scoreMandate(outcomes);

  console.log('Mandate eval: UNVERIFIED. Labels are model-drafted and not checked by a person; corpus is the FIXTURE.');
  console.log(`items ${score.items}, route correct ${score.correct}, accuracy ${score.accuracy === null ? 'n/a' : score.accuracy.toFixed(3)}`);
  console.log(`by status: ${JSON.stringify(score.byStatus)}`);

}

main().catch((error) => {
  console.error("mandate eval failed:", (error as Error).message);
  process.exitCode = 1;
});
