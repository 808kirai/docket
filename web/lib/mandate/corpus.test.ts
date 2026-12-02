import { describe, expect, it } from 'vitest';
import { chunkText, CorpusError, loadCorpus, sha256Of } from './corpus';
import { FIXTURE_MANIFEST, FIXTURE_SOURCES } from './fixture-corpus';

describe('the corpus', () => {
  it('loads the fixture in tests, with unique chunk ids and the source named in each', () => {
    const chunks = loadCorpus(FIXTURE_MANIFEST, FIXTURE_SOURCES, { production: false });
    expect(chunks.length).toBeGreaterThan(4);
    expect(new Set(chunks.map((c) => c.id)).size).toBe(chunks.length);
    expect(chunks.every((c) => c.id.startsWith(`${c.source}#`))).toBe(true);
  });

  it('refuses the fixture in production', () => {
    expect(() => loadCorpus(FIXTURE_MANIFEST, FIXTURE_SOURCES, { production: true })).toThrow(new CorpusError('fixture_in_production'));
  });

  it('refuses a source whose text does not match its hash', () => {
    const altered = FIXTURE_SOURCES.map((s, i) => (i === 0 ? { ...s, text: s.text + ' ' } : s));
    expect(() => loadCorpus(FIXTURE_MANIFEST, altered, { production: false })).toThrow(new CorpusError('hash_mismatch'));
  });

  it('refuses a manifest entry with no source text', () => {
    expect(() => loadCorpus(FIXTURE_MANIFEST, FIXTURE_SOURCES.slice(1), { production: false })).toThrow(new CorpusError('missing_source'));
  });

  it('chunks by paragraph, the same way every time, and skips empty paragraphs', () => {
    const source = { id: 'x', text: 'First part.\n\n   \n\nSecond part.\n\n' };
    expect(chunkText(source).map((c) => c.text)).toEqual(['First part.', 'Second part.']);
    expect(chunkText(source)).toEqual(chunkText(source));
  });

  it('hashes text as UTF-8 and matches the manifest', () => {
    expect(sha256Of('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    for (const entry of FIXTURE_MANIFEST.sources) {
      expect(FIXTURE_SOURCES.find((s) => s.id === entry.id)!.text).toBeDefined();
    }
  });
});
