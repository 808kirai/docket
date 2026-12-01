// A cache for LLM answers, so a repeated call (the demo personas, a refresh, a retry by the user)
// does not spend the free-tier quota again (docs/plan.md, prompt rule 7).
//
// In Python terms: a dict from a key to a string, behind a tiny interface so the place it lives
// can change without touching llm.ts.
//
// What is stored: only the model's answer as it came back, still full of placeholders such as
// [PERSON_1]. Never the token map, never the original text. A cached answer is turned back into
// real values by the CURRENT caller's own map, so it can only ever show that caller their own data.
//
// The key: a hash of the scope (the case or the user), the model, the prompt version, the
// instructions, the answer schema, and the REDACTED input. A different scope, model, prompt version
// or text is a different key, so one person's answer cannot be served to another, and a changed
// prompt cannot be served a stale answer.
//
// Where it lives, and why: in memory, in the server process, for now. A table would need a new
// migration (0001-0006 are applied to the hosted database and frozen) and row-level security, which
// belong to the database work package. Known gap: on a serverless host the memory does not survive
// a restart or a second instance, and the plan wants the demo personas' answers to survive. The
// interface is ready for that: `record.cacheKey` and `record.redactedOutput` from every call are
// what a database-backed LlmCache (the ai_suggestions table: prompt_hash, redacted_input,
// output_json) would store, and preload() loads them back at start-up.

import { createHash } from "node:crypto";

export interface LlmCache {
  get(key: string): Promise<string | undefined>;
  set(key: string, redactedOutput: string): Promise<void>;
}

export const sha256 = (value: unknown): string =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

export interface CacheKeyParts {
  scope: string;
  model: string;
  promptVersion: string;
  instructions: string;
  schemaJson: string;
  /** Each document's label and REDACTED text. */
  documents: readonly { label: string; redactedText: string }[];
}

export function cacheKey(parts: CacheKeyParts): string {
  return sha256([
    "llm-cache-v1",
    parts.scope,
    parts.model,
    parts.promptVersion,
    parts.instructions,
    parts.schemaJson,
    parts.documents.map((d) => [d.label, d.redactedText]),
  ]);
}

/** In the memory of this process. Oldest entries go first once `maxEntries` is reached. */
export class MemoryLlmCache implements LlmCache {
  private readonly entries = new Map<string, string>();
  constructor(private readonly maxEntries = 500) {}

  async get(key: string): Promise<string | undefined> {
    return this.entries.get(key);
  }

  async set(key: string, redactedOutput: string): Promise<void> {
    this.entries.delete(key);
    this.entries.set(key, redactedOutput);
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }

  get size(): number {
    return this.entries.size;
  }
}

/** Load answers recorded earlier (from `record.cacheKey` and `record.redactedOutput`) into a cache.
 *  This is how demo answers can survive a restart once they are kept in the database. */
export async function preload(
  cache: LlmCache,
  records: readonly { cacheKey: string; redactedOutput: string }[],
): Promise<void> {
  for (const r of records) await cache.set(r.cacheKey, r.redactedOutput);
}
