import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

// "Every LLM call goes through lib/redact.ts then lib/llm.ts. No direct SDK calls." (CLAUDE.md)
// This checks the source, so a later work package cannot quietly go round it.

const WEB = fileURLToPath(new URL("..", import.meta.url));
const SKIP = new Set(["node_modules", ".next", "coverage"]);

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (SKIP.has(name)) return [];
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return walk(path);
    return /\.(ts|tsx|mts|js|mjs)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

const sources = walk(WEB).map((path) => ({
  path: relative(WEB, path).split(sep).join("/"),
  text: readFileSync(path, "utf8"),
}));
const outside = (allowed: string[]) => sources.filter((s) => !allowed.includes(s.path));

describe("LLM calls only go through lib/llm.ts", () => {
  it("provider hosts and endpoints are written only in llm-providers.ts", () => {
    const hosts = /generativelanguage\.googleapis\.com|\/api\/chat\b|chat\/completions|api\.openai\.com|api\.anthropic\.com/;
    const found = outside(["lib/llm-providers.ts"]).filter((s) => hosts.test(s.text));
    expect(found.map((s) => s.path)).toEqual([]);
  });

  it("the provider settings are read only in llm-providers.ts", () => {
    // Reading one of them looks like env.NAME or env["NAME"]. A comment that names one is fine.
    const vars = /(\.|\[\s*["'])(LLM_PROVIDER|GEMINI_API_KEY|GEMINI_MODEL|OLLAMA_BASE_URL|OLLAMA_MODEL|BACKUP_LLM_\w+)\b/;
    const found = outside(["lib/llm-providers.ts"]).filter((s) => vars.test(s.text));
    expect(found.map((s) => s.path)).toEqual([]);
  });

  it("no model SDK is imported anywhere", () => {
    const sdk = /from\s+["'](@google\/generative-ai|@google\/genai|openai|@anthropic-ai\/sdk|ollama|@ai-sdk\/[^"']+|langchain[^"']*)["']/;
    expect(sources.filter((s) => sdk.test(s.text)).map((s) => s.path)).toEqual([]);
    const pkg = JSON.parse(readFileSync(join(WEB, "package.json"), "utf8"));
    const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
    expect(deps.filter((d) => /^(openai|ollama|@google\/(generative-ai|genai)|@anthropic-ai\/sdk|@ai-sdk\/.*|langchain.*)$/.test(d))).toEqual([]);
  });

  it("a provider is only ever called from llm.ts, which redacts first", () => {
    const found = outside(["lib/llm.ts", "lib/llm-providers.ts"]).filter((s) => /\.generate\(/.test(s.text));
    expect(found.map((s) => s.path)).toEqual([]);
    const llm = sources.find((s) => s.path === "lib/llm.ts")!.text;
    expect(llm.indexOf("redactMany(")).toBeGreaterThan(-1);
    expect(llm.indexOf("redactMany(")).toBeLessThan(llm.indexOf("provider.generate("));
  });

  it("the redaction, provider and cache code never log", () => {
    for (const file of ["lib/redact.ts", "lib/redact-data.ts", "lib/llm.ts", "lib/llm-providers.ts", "lib/llm-cache.ts"]) {
      const text = sources.find((s) => s.path === file)!.text;
      expect(text, file).not.toMatch(/\bconsole\.\w+\(/);
    }
  });
});
