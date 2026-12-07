// English words, one per line, from dwyl/english-words (words_alpha.txt), public domain under the
// Unlicense. The licence and the retrieval note are in english-words.LICENSE.md. Used by the redactor
// only, on the server: a capitalised word that is an ordinary English word is not taken for a name.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

let cached: ReadonlySet<string> | null = null;

export function englishWords(): ReadonlySet<string> {
  if (cached === null) {
    const text = readFileSync(fileURLToPath(new URL("./english-words.txt", import.meta.url)), "utf8");
    cached = new Set(text.split(/\r?\n/).filter((w) => w.length > 0));
  }
  return cached;
}
