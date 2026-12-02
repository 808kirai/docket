// Keyword retrieval over the corpus chunks: term frequency with inverse document frequency, and a
// fixed order for ties. No embeddings, no new dependency: the corpus is small, and the scoring is
// something a person can read and explain. Returns at most k chunks, best first.
import type { Chunk } from './corpus';

const STOP = new Set(['the', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'on', 'for', 'is', 'was', 'be', 'by', 'with', 'that', 'it', 'his', 'her', 'their', 'he', 'she', 'they', 'this', 'at', 'as']);

export function tokens(text: string): string[] {
  return text.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 1 && !STOP.has(t));
}

export function retrieve(query: string, chunks: readonly Chunk[], k: number): Chunk[] {
  if (!Number.isInteger(k) || k < 1) throw new RangeError('k must be a whole number of at least 1');
  const terms = [...new Set(tokens(query))];
  if (terms.length === 0 || chunks.length === 0) return [];

  const docs = chunks.map((chunk) => {
    const bag = tokens(chunk.text);
    const counts = new Map<string, number>();
    for (const t of bag) counts.set(t, (counts.get(t) ?? 0) + 1);
    return { chunk, counts, length: Math.max(bag.length, 1) };
  });
  const avg = docs.reduce((sum, d) => sum + d.length, 0) / docs.length;
  const df = new Map<string, number>();
  for (const term of terms) df.set(term, docs.filter((d) => d.counts.has(term)).length);

  const scored = docs.map((doc) => {
    let score = 0;
    for (const term of terms) {
      const f = doc.counts.get(term) ?? 0;
      if (f === 0) continue;
      const n = df.get(term) ?? 0;
      const idf = Math.log(1 + (docs.length - n + 0.5) / (n + 0.5));
      score += idf * ((f * 2.2) / (f + 1.2 * (0.25 + 0.75 * (doc.length / avg))));
    }
    return { chunk: doc.chunk, score };
  });
  return scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || (a.chunk.id < b.chunk.id ? -1 : a.chunk.id > b.chunk.id ? 1 : 0))
    .slice(0, k)
    .map((s) => s.chunk);
}
