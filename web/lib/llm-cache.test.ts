import { describe, it, expect } from "vitest";
import { z } from "zod";
import { callLlm } from "./llm";
import type { LlmCall } from "./llm";
import { cacheKey, MemoryLlmCache, preload } from "./llm-cache";
import type { CacheKeyParts } from "./llm-cache";
import type { GenerateRequest, LlmProvider } from "./llm-providers";

// Every name and number here is invented. The fake provider counts how often it is asked.

function counting(answer: string, model = "fake-model-1") {
  const requests: GenerateRequest[] = [];
  const provider: LlmProvider = {
    name: "fake",
    model,
    async generate(request) {
      requests.push(request);
      return answer;
    },
  };
  return { provider, requests };
}

const schema = z.object({ summary: z.string() });
const ANSWER = JSON.stringify({ summary: "[PERSON_1] reported the matter." });

const call = (overrides: Partial<LlmCall<typeof schema>> = {}): LlmCall<typeof schema> => ({
  instructions: "Summarise the letter.",
  documents: [{ label: "letter", text: "Wanjiku Kamau wrote about the plot." }],
  schema,
  scope: "case-1",
  promptVersion: "v1",
  ...overrides,
});

describe("the cache key", () => {
  const parts: CacheKeyParts = {
    scope: "case-1",
    model: "m",
    promptVersion: "v1",
    instructions: "do it",
    schemaJson: "{}",
    documents: [{ label: "a", redactedText: "[PERSON_1] wrote" }],
  };

  it("is the same for the same parts", () => {
    expect(cacheKey(parts)).toBe(cacheKey({ ...parts }));
    expect(cacheKey(parts)).toMatch(/^[0-9a-f]{64}$/);
  });

  it.each<[string, Partial<CacheKeyParts>]>([
    ["scope", { scope: "case-2" }],
    ["model", { model: "m2" }],
    ["prompt version", { promptVersion: "v2" }],
    ["instructions", { instructions: "do something else" }],
    ["schema", { schemaJson: '{"a":1}' }],
    ["redacted text", { documents: [{ label: "a", redactedText: "[PERSON_2] wrote" }] }],
    ["document label", { documents: [{ label: "b", redactedText: "[PERSON_1] wrote" }] }],
  ])("changes when the %s changes", (_what, change) => {
    expect(cacheKey({ ...parts, ...change })).not.toBe(cacheKey(parts));
  });

  it("cannot be confused by moving text between fields", () => {
    const a = cacheKey({ ...parts, scope: "ab", model: "c" });
    const b = cacheKey({ ...parts, scope: "a", model: "bc" });
    expect(a).not.toBe(b);
  });
});

describe("caching an answer", () => {
  it("serves a repeated call from the cache, and says so", async () => {
    const cache = new MemoryLlmCache();
    const { provider, requests } = counting(ANSWER);

    const first = await callLlm(call(), { provider, cache });
    const second = await callLlm(call(), { provider, cache });

    expect(requests).toHaveLength(1);
    expect(first.ok && second.ok).toBe(true);
    expect(first.record.cached).toBe(false);
    expect(second.record.cached).toBe(true);
    expect(second).toMatchObject({ ok: true, data: { summary: "Wanjiku Kamau reported the matter." } });
  });

  it("a different scope never gets another scope's answer", async () => {
    const cache = new MemoryLlmCache();
    const { provider, requests } = counting(ANSWER);

    await callLlm(call({ scope: "case-1" }), { provider, cache });
    const other = await callLlm(call({ scope: "case-2" }), { provider, cache });

    expect(requests).toHaveLength(2);
    expect(other.record.cached).toBe(false);
  });

  it.each<[string, Partial<LlmCall<typeof schema>>]>([
    ["prompt version", { promptVersion: "v2" }],
    ["text", { documents: [{ label: "letter", text: "Otieno Odhiambo wrote about a different plot." }] }],
    ["instructions", { instructions: "Summarise the letter in one line." }],
  ])("a changed %s is a miss", async (_what, change) => {
    const cache = new MemoryLlmCache();
    const { provider, requests } = counting(ANSWER);

    await callLlm(call(), { provider, cache });
    await callLlm(call(change), { provider, cache });

    expect(requests).toHaveLength(2);
  });

  it("a different model is a miss", async () => {
    const cache = new MemoryLlmCache();
    const a = counting(ANSWER, "model-a");
    const b = counting(ANSWER, "model-b");

    await callLlm(call(), { provider: a.provider, cache });
    await callLlm(call(), { provider: b.provider, cache });

    expect(b.requests).toHaveLength(1);
  });

  it("stores only the redacted answer: placeholders in it, no name, no map", async () => {
    const cache = new MemoryLlmCache();
    const { provider } = counting(ANSWER);
    const result = await callLlm(call(), { provider, cache });

    const stored = await cache.get(result.record.cacheKey);
    expect(stored).toBe(ANSWER);
    expect(stored).toContain("[PERSON_1]");
    expect(stored).not.toContain("Wanjiku");
  });

  it("restores a cached answer with the CURRENT caller's own values, never another person's", async () => {
    const cache = new MemoryLlmCache();
    const { provider, requests } = counting(ANSWER);
    // Same scope, and texts that redact to the same thing: "[PERSON_1] wrote about the plot."
    const mine = call({ documents: [{ label: "letter", text: "Wanjiku Kamau wrote about the plot." }] });
    const yours = call({ documents: [{ label: "letter", text: "Otieno Odhiambo wrote about the plot." }] });

    await callLlm(mine, { provider, cache });
    const second = await callLlm(yours, { provider, cache });

    expect(requests).toHaveLength(1); // identical redacted input: a hit
    expect(second).toMatchObject({ ok: true, data: { summary: "Otieno Odhiambo reported the matter." } });
    expect(JSON.stringify(second)).not.toContain("Wanjiku");
  });

  it("ignores a cached answer that no longer passes the schema", async () => {
    const cache = new MemoryLlmCache();
    const { provider, requests } = counting(ANSWER);
    const first = await callLlm(call(), { provider, cache });
    await cache.set(first.record.cacheKey, JSON.stringify({ not: "the schema" }));

    const again = await callLlm(call(), { provider, cache });

    expect(requests).toHaveLength(2);
    expect(again.ok).toBe(true);
  });

  it("does not cache a failure", async () => {
    const cache = new MemoryLlmCache();
    const bad = counting("not json");
    const result = await callLlm(call(), { provider: bad.provider, cache });
    expect(result.ok).toBe(false);
    expect(cache.size).toBe(0);
  });

  it("cache: null turns caching off", async () => {
    const { provider, requests } = counting(ANSWER);
    await callLlm(call(), { provider, cache: null });
    await callLlm(call(), { provider, cache: null });
    expect(requests).toHaveLength(2);
  });
});

describe("MemoryLlmCache and preload", () => {
  it("drops the oldest entries past its limit", async () => {
    const cache = new MemoryLlmCache(2);
    await cache.set("a", "1");
    await cache.set("b", "2");
    await cache.set("c", "3");
    expect(await cache.get("a")).toBeUndefined();
    expect(await cache.get("c")).toBe("3");
    expect(cache.size).toBe(2);
  });

  it("preload() loads answers recorded earlier, so a demo answer can survive a restart", async () => {
    const recorder = new MemoryLlmCache();
    const { provider } = counting(ANSWER);
    const first = await callLlm(call(), { provider, cache: recorder });

    // A new process: an empty cache, loaded from what was stored with the suggestion.
    const fresh = new MemoryLlmCache();
    await preload(fresh, [{ cacheKey: first.record.cacheKey, redactedOutput: first.record.redactedOutput! }]);
    const quiet = counting("this must not be asked");
    const again = await callLlm(call(), { provider: quiet.provider, cache: fresh });

    expect(quiet.requests).toHaveLength(0);
    expect(again).toMatchObject({ ok: true, record: { cached: true }, data: { summary: "Wanjiku Kamau reported the matter." } });
  });
});
