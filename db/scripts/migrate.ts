// make migrate: applies the migrations the hosted database doesn't have yet. Keeps its data.
import { inTransaction } from '../lib/db';
import { loadEnv, PlainError, runScript, withHostedDb } from '../lib/hosted';
import { applyMigrations } from '../lib/migrations';
import { dbState } from '../lib/reset';

await runScript(async () => {
  loadEnv();
  await withHostedDb(async (db) => {
    if ((await dbState(db)) !== 'demo') throw new PlainError('Run make seed first: this database was not made by it.');
    const applied = await inTransaction(db, () => applyMigrations(db));
    console.log(applied.length > 0 ? `Applied: ${applied.join(', ')}` : 'Already up to date.');
  });
});
