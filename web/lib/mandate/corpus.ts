// The retrieval corpus: the text of s.53 and the LSK Code, as chunks, each with an id. A source is
// accepted only if its text matches the sha256 in the manifest, so a changed or damaged copy is refused.
// A FIXTURE corpus (invented text for tests) is refused in production.
import { createHash } from 'node:crypto';

export interface SourceText {
  id: string; // e.g. 'advocates-act-s53'
  text: string;
}

/**
 * How a source is cut into chunks. Without it, paragraphs (blank-line separated) are the chunks.
 * With it, a chunk starts at each line that matches `lineStart`; text before the first match is
 * dropped (a masthead). Lines between a `drop.from` line and the next `drop.to` line are removed first.
 */
export interface SplitRule {
  lineStart: string; // a regular expression, matched against each line
  drop?: { from: string; to: string }[];
}

export interface ManifestEntry {
  id: string;
  title: string;
  url: string;
  retrievedOn: string; // YYYY-MM-DD
  sha256: string;
  split?: SplitRule;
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

/** Paragraphs (blank-line separated) are chunks, unless a split rule says otherwise. Empty ones are skipped. */
export function chunkText(source: SourceText, split?: SplitRule): Chunk[] {
  if (split) return chunkByRule(source, split);
  const paragraphs = source.text.split(/\n\s*\n/).map((p) => p.trim()).filter((p) => p.length > 0);
  return paragraphs.map((text, index) => ({ id: `${source.id}#${index + 1}`, source: source.id, text }));
}

function chunkByRule(source: SourceText, split: SplitRule): Chunk[] {
  let lines = source.text.split(/\r?\n/);
  for (const range of split.drop ?? []) {
    const from = new RegExp(range.from);
    const to = new RegExp(range.to);
    const kept: string[] = [];
    let dropping = false;
    for (const line of lines) {
      if (!dropping && from.test(line)) dropping = true;
      else if (dropping && to.test(line)) dropping = false;
      if (!dropping) kept.push(line);
    }
    lines = kept;
  }
  const start = new RegExp(split.lineStart);
  const chunks: string[] = [];
  let current: string[] | null = null;
  for (const line of lines) {
    if (start.test(line)) {
      if (current) chunks.push(current.join('\n'));
      current = [line];
    } else if (current) {
      current.push(line);
    }
  }
  if (current) chunks.push(current.join('\n'));
  return chunks
    .map((text) => text.replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, ' ').trim())
    .filter((text) => text.length > 0)
    .map((text, index) => ({ id: `${source.id}#${index + 1}`, source: source.id, text }));
}

export function loadCorpus(manifest: Manifest, sources: SourceText[], options: { production: boolean }): Chunk[] {
  if (manifest.fixture && options.production) throw new CorpusError('fixture_in_production');
  const chunks: Chunk[] = [];
  for (const entry of manifest.sources) {
    const source = sources.find((s) => s.id === entry.id);
    if (!source) throw new CorpusError('missing_source');
    if (sha256Of(source.text) !== entry.sha256) throw new CorpusError('hash_mismatch');
    chunks.push(...chunkText(source, entry.split));
  }
  const ids = new Set(chunks.map((c) => c.id));
  if (ids.size !== chunks.length) throw new Error('corpus: chunk ids must be unique');
  return chunks;
}
