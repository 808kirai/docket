import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The callback secret is read from the environment and listed, with no value, in .env.example.
// (env-example.test.ts is not touched: it checks only its own list of names.)
describe('.env.example', () => {
  const lines = readFileSync(fileURLToPath(new URL('../../../.env.example', import.meta.url)), 'utf8').split(/\r?\n/);
  const found = lines.filter((l) => l.startsWith('AT_CALLBACK_SECRET='));

  it('lists AT_CALLBACK_SECRET once, with no value', () => {
    expect(found).toHaveLength(1);
    expect(found[0]!.slice('AT_CALLBACK_SECRET='.length).replace(/\s+#.*$/, '').trim()).toBe('');
  });
});
