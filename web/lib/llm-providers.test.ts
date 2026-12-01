import { describe, it, expect, vi, afterEach } from "vitest";
import { getProvider, LlmProviderError, PROVIDER_NAMES } from "./llm-providers";
import type { Env, FetchLike, GenerateRequest } from "./llm-providers";

// No network and no real key: every call goes to a fake fetch. The "keys" below are made up.

const REQUEST: GenerateRequest = {
  system: "SYSTEM-TEXT-7731",
  user: "USER-TEXT-9042",
  temperature: 0.2,
  timeoutSeconds: 30,
};
const KEYS = { GEMINI_API_KEY: "gem-key-abc123", BACKUP_LLM_API_KEY: "bak-key-xyz789" };
const ENV: Env = {
  ...KEYS,
  GEMINI_MODEL: "gemini-test-001",
  OLLAMA_BASE_URL: "http://localhost:11434/",
  OLLAMA_MODEL: "llama-test",
  BACKUP_LLM_BASE_URL: "https://api.backup.example/v1/",
  BACKUP_LLM_MODEL: "backup-test",
};

interface Call {
  url: string;
  headers: Record<string, string>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the parsed JSON body of a fake request
  body: Record<string, any>;
  signal: unknown;
}

function fakeFetch(answer: unknown, status = 200) {
  const calls: Call[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    calls.push({
      url,
      headers: init.headers as Record<string, string>,
      body: JSON.parse(init.body as string),
      signal: init.signal,
    });
    return new Response(typeof answer === "string" ? answer : JSON.stringify(answer), { status });
  };
  return { fetchImpl, calls };
}

const ANSWERS = {
  gemini: { candidates: [{ content: { parts: [{ text: '{"ok":' }, { text: "true}" }] }, finishReason: "STOP" }] },
  ollama: { message: { role: "assistant", content: '{"ok":true}' }, done: true },
  backup: { choices: [{ message: { role: "assistant", content: '{"ok":true}' } }] },
} as const;

afterEach(() => vi.restoreAllMocks());

describe("switching provider is an environment change only", () => {
  it.each(PROVIDER_NAMES)("%s: same call, same answer", async (name) => {
    const { fetchImpl, calls } = fakeFetch(ANSWERS[name]);
    const provider = getProvider({ ...ENV, LLM_PROVIDER: name }, fetchImpl);

    expect(provider.name).toBe(name);
    expect(await provider.generate(REQUEST)).toBe('{"ok":true}');
    expect(calls).toHaveLength(1);
    // The system and user text reach the provider whole.
    const sent = JSON.stringify(calls[0].body);
    expect(sent).toContain("SYSTEM-TEXT-7731");
    expect(sent).toContain("USER-TEXT-9042");
  });

  it("reads LLM_PROVIDER on every call, so changing the variable is the whole switch", async () => {
    const env: Record<string, string> = { ...ENV, LLM_PROVIDER: "ollama" } as Record<string, string>;
    const hits: string[] = [];
    const fetchImpl: FetchLike = async (url) => {
      hits.push(url);
      const answer = url.includes("11434") ? ANSWERS.ollama : url.includes("backup") ? ANSWERS.backup : ANSWERS.gemini;
      return new Response(JSON.stringify(answer));
    };
    for (const name of ["ollama", "backup", "gemini", "ollama"]) {
      env.LLM_PROVIDER = name;
      await getProvider(env, fetchImpl).generate(REQUEST);
    }
    expect(hits.map((u) => new URL(u).host)).toEqual([
      "localhost:11434",
      "api.backup.example",
      "generativelanguage.googleapis.com",
      "localhost:11434",
    ]);
  });

  it("accepts the provider name in any case", () => {
    expect(getProvider({ ...ENV, LLM_PROVIDER: " Gemini " }).name).toBe("gemini");
  });
});

describe("request shapes", () => {
  it("gemini: model in the URL, key in a header (never the URL), JSON asked for", async () => {
    const { fetchImpl, calls } = fakeFetch(ANSWERS.gemini);
    await getProvider({ ...ENV, LLM_PROVIDER: "gemini" }, fetchImpl).generate(REQUEST);

    const [call] = calls;
    expect(call.url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-test-001:generateContent");
    expect(call.url).not.toContain(KEYS.GEMINI_API_KEY);
    expect(call.headers["x-goog-api-key"]).toBe(KEYS.GEMINI_API_KEY);
    expect(call.body.systemInstruction.parts[0].text).toBe(REQUEST.system);
    expect(call.body.contents[0]).toEqual({ role: "user", parts: [{ text: REQUEST.user }] });
    expect(call.body.generationConfig).toEqual({ temperature: 0.2, responseMimeType: "application/json" });
    expect(call.signal).toBeInstanceOf(AbortSignal); // there is a time limit
  });

  it("gemini: a model written as models/NAME is accepted", async () => {
    const { fetchImpl, calls } = fakeFetch(ANSWERS.gemini);
    await getProvider({ ...ENV, GEMINI_MODEL: "models/gemini-test-001", LLM_PROVIDER: "gemini" }, fetchImpl).generate(REQUEST);
    expect(calls[0].url).toContain("/models/gemini-test-001:generateContent");
  });

  it("ollama: /api/chat with system and user messages, JSON format, no key", async () => {
    const { fetchImpl, calls } = fakeFetch(ANSWERS.ollama);
    await getProvider({ ...ENV, LLM_PROVIDER: "ollama" }, fetchImpl).generate(REQUEST);

    const [call] = calls;
    expect(call.url).toBe("http://localhost:11434/api/chat"); // the trailing slash is dropped
    expect(call.body).toEqual({
      model: "llama-test",
      messages: [
        { role: "system", content: REQUEST.system },
        { role: "user", content: REQUEST.user },
      ],
      stream: false,
      format: "json",
      options: { temperature: 0.2 },
    });
    expect(Object.keys(call.headers).join()).not.toMatch(/authorization|key/i);
  });

  it("backup: an OpenAI-style chat call with the key in an Authorization header", async () => {
    const { fetchImpl, calls } = fakeFetch(ANSWERS.backup);
    await getProvider({ ...ENV, LLM_PROVIDER: "backup" }, fetchImpl).generate(REQUEST);

    const [call] = calls;
    expect(call.url).toBe("https://api.backup.example/v1/chat/completions");
    expect(call.url).not.toContain(KEYS.BACKUP_LLM_API_KEY);
    expect(call.headers.authorization).toBe(`Bearer ${KEYS.BACKUP_LLM_API_KEY}`);
    expect(call.body.model).toBe("backup-test");
    expect(call.body.temperature).toBe(0.2);
    expect(call.body.response_format).toEqual({ type: "json_object" });
  });

  it("the model comes from the environment: changing it changes the request", async () => {
    const { fetchImpl, calls } = fakeFetch(ANSWERS.ollama);
    await getProvider({ ...ENV, OLLAMA_MODEL: "another-model", LLM_PROVIDER: "ollama" }, fetchImpl).generate(REQUEST);
    expect(calls[0].body.model).toBe("another-model");
  });
});

describe("configuration errors say what is missing without saying more", () => {
  const cases: [string, Env][] = [
    ["no LLM_PROVIDER", { ...ENV }],
    ["an unknown LLM_PROVIDER", { ...ENV, LLM_PROVIDER: "gpt-whatever" }],
    ["gemini without a key", { ...ENV, LLM_PROVIDER: "gemini", GEMINI_API_KEY: "" }],
    ["gemini without a model", { ...ENV, LLM_PROVIDER: "gemini", GEMINI_MODEL: undefined }],
    ["ollama without a model", { ...ENV, LLM_PROVIDER: "ollama", OLLAMA_MODEL: " " }],
    ["ollama without a base URL", { ...ENV, LLM_PROVIDER: "ollama", OLLAMA_BASE_URL: undefined }],
    ["backup without a key", { ...ENV, LLM_PROVIDER: "backup", BACKUP_LLM_API_KEY: undefined }],
    ["backup without a base URL", { ...ENV, LLM_PROVIDER: "backup", BACKUP_LLM_BASE_URL: undefined }],
    ["backup without a model", { ...ENV, LLM_PROVIDER: "backup", BACKUP_LLM_MODEL: undefined }],
  ];
  it.each(cases)("%s is not_configured", (_label, env) => {
    expect(() => getProvider(env)).toThrow(LlmProviderError);
    try {
      getProvider(env);
    } catch (e) {
      expect((e as LlmProviderError).code).toBe("not_configured");
      expect((e as Error).message).toBe("not_configured");
    }
  });

  it("no model name is written in the code: with the variable unset there is no default", () => {
    expect(() => getProvider({ ...ENV, LLM_PROVIDER: "gemini", GEMINI_MODEL: "" })).toThrow(/not_configured/);
  });
});

describe("failures become short codes", () => {
  const run = (name: string, answer: unknown, status = 200) => {
    const { fetchImpl } = fakeFetch(answer, status);
    return getProvider({ ...ENV, LLM_PROVIDER: name }, fetchImpl).generate(REQUEST);
  };
  const codeOf = async (promise: Promise<unknown>) => {
    try {
      await promise;
    } catch (e) {
      return e instanceof LlmProviderError ? `${e.code}${e.status ? ":" + e.status : ""}` : "other";
    }
    return "none";
  };

  it("a rate limit or server error is http_error with the status", async () => {
    expect(await codeOf(run("gemini", { error: "x" }, 429))).toBe("http_error:429");
    expect(await codeOf(run("ollama", "oops", 500))).toBe("http_error:500");
    expect(await codeOf(run("backup", {}, 503))).toBe("http_error:503");
  });

  it("a network failure is network, and its message (which may hold the URL) is dropped", async () => {
    const fetchImpl: FetchLike = async (url) => {
      throw new TypeError(`fetch failed: ${url} ${KEYS.GEMINI_API_KEY}`);
    };
    const provider = getProvider({ ...ENV, LLM_PROVIDER: "gemini" }, fetchImpl);
    const error = (await provider.generate(REQUEST).catch((e) => e)) as LlmProviderError;
    expect(error.code).toBe("network");
    expect(error.message).toBe("network");
    expect(JSON.stringify(error)).not.toContain(KEYS.GEMINI_API_KEY);
  });

  it("an answer that is not JSON is bad_response", async () => {
    expect(await codeOf(run("ollama", "<html>nope</html>"))).toBe("bad_response");
  });

  it("gemini: a blocked prompt or a filtered answer is blocked", async () => {
    expect(await codeOf(run("gemini", { promptFeedback: { blockReason: "SAFETY" } }))).toBe("blocked");
    expect(await codeOf(run("gemini", { candidates: [{ finishReason: "SAFETY" }] }))).toBe("blocked");
  });

  it("gemini: no text is empty, and a cut-off answer is still returned for the caller to judge", async () => {
    expect(await codeOf(run("gemini", { candidates: [] }))).toBe("empty");
    const cut = { candidates: [{ content: { parts: [{ text: '{"a":' }] }, finishReason: "MAX_TOKENS" }] };
    expect(await run("gemini", cut)).toBe('{"a":');
  });

  it("ollama and backup: a missing or empty message is bad_response or empty", async () => {
    expect(await codeOf(run("ollama", { done: true }))).toBe("bad_response");
    expect(await codeOf(run("ollama", { message: { content: "  " } }))).toBe("empty");
    expect(await codeOf(run("backup", { choices: [] }))).toBe("bad_response");
  });
});

describe("nothing is logged", () => {
  it("no console method is called, for success or failure", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    for (const name of PROVIDER_NAMES) {
      const ok = fakeFetch(ANSWERS[name]).fetchImpl;
      await getProvider({ ...ENV, LLM_PROVIDER: name }, ok).generate(REQUEST);
      const bad = fakeFetch({}, 500).fetchImpl;
      await getProvider({ ...ENV, LLM_PROVIDER: name }, bad).generate(REQUEST).catch(() => {});
    }
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });
});
