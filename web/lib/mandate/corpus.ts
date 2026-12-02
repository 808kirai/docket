// The retrieval corpus: the text of s.53 and the LSK Code, as chunks, each with an id. A source is
// accepted only if its text matches the sha256 in the manifest, so a changed or damaged copy is refused.
// A FIXTURE corpus (invented text for tests) is refused in production.
import { createHash } from 'node:crypto';

export interface SourceText {
  id: string; // e.g. 'advocates-act-s53'
  text: string;
}

export interface ManifestEntry {
  id: string;
  title: string;
  url: string;
  retrievedOn: string; // YYYY-MM-DD
  sha256: string;
}

export interface Manifest {
  /** true only for invented test text. */
  fixture: boolean;
  sources: ManifestEntry[];
}

export interface Chunk {
  id: string; // '<source id>#<n>', unique
  source: string;
  text: string;
}

export class CorpusError extends Error {
  constructor(readonly code: 'hash_mismatch' | 'fixture_in_production' | 'missing_source') {
    super(code);
    this.name = 'CorpusError';
  }
}

export function sha256Of(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/** Paragraphs (blank-line separated) are chunks; a paragraph of spaces is skipped. */
export function chunkText(source: SourceText): Chunk[] {
  const paragraphs = source.text.split(/\n\s*\n/).map((p) => p.trim()).filter((p) => p.length > 0);
  return paragraphs.map((text, index) => ({ id: `${source.id}#${index + 1}`, source: source.id, text }));
}

export function loadCorpus(manifest: Manifest, sources: SourceText[], options: { production: boolean }): Chunk[] {
  if (manifest.fixture && options.production) throw new CorpusError('fixture_in_production');
  const chunks: Chunk[] = [];
  for (const entry of manifest.sources) {
    const source = sources.find((s) => s.id === entry.id);
    if (!source) throw new CorpusError('missing_source');
    if (sha256Of(source.text) !== entry.sha256) throw new CorpusError('hash_mismatch');
    chunks.push(...chunkText(source));
  }
  const ids = new Set(chunks.map((c) => c.id));
  if (ids.size !== chunks.length) throw new Error('corpus: chunk ids must be unique');
  return chunks;
}
