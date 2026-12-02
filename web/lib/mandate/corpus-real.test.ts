// The real corpus in eval/corpus/: s.53 (transcribed from screenshots of Kenya Law, as at 26 April 2024)
// and the LSK Code of Standards (Gazette Notice No. 5212). Each source is checked against its sha256.
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CorpusError, loadCorpus, sha256Of } from './corpus';
import { readCorpusFiles } from './corpus-files';
import { quoteIsVerbatim } from './citation';

const DIR = join(__dirname, '..', '..', '..', 'eval', 'corpus');

describe('the real corpus', () => {
  const chunks = readCorpusFiles(DIR, { production: true });

  it('loads both sources, with unique ids and the source named in each chunk', () => {
    expect(new Set(chunks.map((c) => c.id)).size).toBe(chunks.length);
    expect(chunks.some((c) => c.source === 'advocates-act-s53')).toBe(true);
    expect(chunks.some((c) => c.source === 'lsk-code-2017')).toBe(true);
  });

  it('cuts s.53 at each numbered subsection, with its heading and clauses kept in the same chunk', () => {
    const s53 = chunks.filter((c) => c.source === 'advocates-act-s53');
    expect(s53.find((c) => c.text.startsWith('(4) '))!.text).toContain('(a) if it appears to the Commission');
  });

  it('keeps the masthead and the Part III table out of the LSK chunks', () => {
    const lsk = chunks.filter((c) => c.source === 'lsk-code-2017');
    expect(lsk.some((c) => c.text.includes('PART III'))).toBe(false);
    expect(lsk.some((c) => c.text.includes('THE KENYA GAZETTE'))).toBe(false);
    expect(lsk.some((c) => c.text.startsWith('80. SOPPEC'))).toBe(true);
  });

  it('a verbatim quote from s.53 passes the citation check against its chunk', () => {
    const chunk = chunks.find((c) => c.text.startsWith('(4) '))!;
    expect(quoteIsVerbatim('It shall be the duty of the Commission to receive and consider a complaint', chunk.text)).toBe(true);
  });

  it('the manifest hashes match the files in the repository', () => {
    const fs = require('node:fs') as typeof import('node:fs');
    const manifest = JSON.parse(fs.readFileSync(join(DIR, 'manifest.json'), 'utf8')) as { sources: { id: string; sha256: string }[] };
    for (const entry of manifest.sources) {
      const text = fs.readFileSync(join(DIR, `${entry.id}.txt`), 'utf8').replace(/\r\n/g, '\n');
      expect(sha256Of(text), entry.id).toBe(entry.sha256);
    }
  });

  it('refuses a source that has been edited after the manifest was made', () => {
    const fs = require('node:fs') as typeof import('node:fs');
    const manifest = JSON.parse(fs.readFileSync(join(DIR, 'manifest.json'), 'utf8'));
    const text = fs.readFileSync(join(DIR, 'advocates-act-s53.txt'), 'utf8').replace(/\r\n/g, '\n');
    expect(() => loadCorpus(manifest, [{ id: 'advocates-act-s53', text: text.replace('Commission', 'Committee') }, { id: 'lsk-code-2017', text: '' }], { production: true }))
      .toThrow(new CorpusError('hash_mismatch'));
  });
});
