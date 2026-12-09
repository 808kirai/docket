// Where the legal-text corpus is when MANDATE_CORPUS_DIR is not set: a copy committed under this folder, so the
// deployed bundle carries it (next.config.ts outputFileTracingIncludes lists it for the case pages). The copy is
// checked byte for byte against eval/corpus by corpus-default.test.ts, so the two cannot drift apart.
import { resolve } from 'node:path';

export const DEFAULT_CORPUS_DIR = resolve(process.cwd(), 'lib', 'mandate', 'corpus');
