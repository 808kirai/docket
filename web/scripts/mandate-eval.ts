// Runs the mandate assistant over eval/data/mandate-dev.jsonl and prints the route accuracy.
// Run from the repository root, with the db package's tsx:
//   db/node_modules/.bin/tsx web/scripts/mandate-eval.ts
// The labels are drafted by the model and not checked by a person; the corpus is eval/corpus
// (s.53 checked by the user on 2 Dec 2026; the LSK Code extraction is not yet checked). So every number is UNVERIFIED.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { readCorpusFiles } from '../lib/mandate/corpus-files';
import { parseDevSet, runMandateEval, scoreMandate } from '../lib/mandate/eval';

async function main(): Promise<void> {
  const file = resolve(process.cwd(), 'eval/data/mandate-dev.jsonl');
  const items = parseDevSet(readFileSync(file, 'utf8'));
  const corpus = readCorpusFiles(resolve(process.cwd(), 'eval/corpus'), { production: false });

  const outcomes = await runMandateEval(items, corpus, {});
  const score = scoreMandate(outcomes);

  console.log('Mandate eval: UNVERIFIED. Labels are model-drafted and not checked by a person; corpus is the real s.53 and LSK Code in eval/corpus.');
  console.log(`items ${score.items}, route correct ${score.correct}, accuracy ${score.accuracy === null ? 'n/a' : score.accuracy.toFixed(3)}`);
  console.log(`by status: ${JSON.stringify(score.byStatus)}`);

}

main().catch((error) => {
  console.error("mandate eval failed:", (error as Error).message);
  process.exitCode = 1;
});
