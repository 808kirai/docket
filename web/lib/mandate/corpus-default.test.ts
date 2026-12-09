// The corpus the suggestions read by default: the committed copy under lib/mandate/corpus loads, matches the repository's
// corpus byte for byte, and is what a deployed bundle finds without MANDATE_CORPUS_DIR.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CORPUS_DIR } from './corpus-default';
import { readCorpusFiles } from './corpus-files';

const REPO_CORPUS = join(__dirname, '..', '..', '..', 'eval', 'corpus');

describe('the default corpus', () => {
  it('loads from the default path with the production checks', () => {
    const chunks = readCorpusFiles(DEFAULT_CORPUS_DIR, { production: true });
    expect(chunks.length).toBeGreaterThan(0);
  });

  it('is the same bytes as the repository corpus, file for file', () => {
    const names = readdirSync(REPO_CORPUS).sort();
    expect(readdirSync(DEFAULT_CORPUS_DIR).sort()).toEqual(names);
    for (const name of names) {
      expect(readFileSync(join(DEFAULT_CORPUS_DIR, name)).equals(readFileSync(join(REPO_CORPUS, name))), name).toBe(true);
    }
  });
});
