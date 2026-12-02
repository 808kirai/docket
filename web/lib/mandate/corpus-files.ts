// Reads the real corpus from eval/corpus/: the manifest and the source texts. Node only (server and eval).
// Every source is then checked against its sha256 by loadCorpus(), so a changed file is refused.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadCorpus, type Chunk, type Manifest, type SourceText } from './corpus';

export function readCorpusFiles(dir: string, options: { production: boolean }): Chunk[] {
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as Manifest;
  const sources: SourceText[] = manifest.sources.map((entry) => ({
    id: entry.id,
    text: readFileSync(join(dir, `${entry.id}.txt`), 'utf8').replace(/\r\n/g, '\n'),
  }));
  return loadCorpus(manifest, sources, options);
}
