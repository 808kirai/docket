// The providers behind lib/llm.ts: Gemini, Ollama, and a backup. Nothing else in the app talks to
// a model. Plain fetch, no SDK, so a test can hand in a fake fetch and no key is ever needed.
//
// In Python terms: each provider is an object with one method, generate(system, user) -> str,
// and getProvider(env) picks one from the LLM_PROVIDER environment variable. Switching provider is
// an environment change only (CLAUDE.md, plan.md prompt rule 6).
//
// What this file never does: log, or put a prompt, an output or a key in an error. Errors carry a
// short code and an HTTP status, nothing else. The key goes in a header, not in the URL.
//
// Request shapes were read from the current docs on 2026-12-01:
//   Gemini  POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent
//           body: systemInstruction, contents[].parts[].text, generationConfig.{temperature,
//           responseMimeType}; answer: candidates[].content.parts[].text; a blocked prompt has no
//           candidates and promptFeedback.blockReason.
//           The reference page shows the key as ?key=. The x-goog-api-key header is what Google's
//           quickstart uses, but it is NOT on the reference page: confirm it once with a real key.
//   Ollama  POST {base}/api/chat   body: model, messages[{role,content}], stream:false,
//           format:"json", options.temperature; answer: message.content.
//   Backup  an OpenAI-compatible chat endpoint (Groq, OpenRouter and similar):
//           POST {base}/chat/completions, Authorization: Bearer; answer: choices[0].message.content.
// The model is always pinned by an environment variable. No model name is written in code.

export type LlmErrorCode =
  | "not_configured" // a variable is missing
  | "network" // could not reach the provider, or it took too long
  | "http_error" // the provider answered with an error status (429, 5xx, ...)
  | "blocked" // the provider refused to answer (safety filter)
  | "empty" // no text came back
  | "bad_response"; // the answer was not in the shape the docs describe

/** An error with a code and nothing else. It never holds a prompt, an answer or a key. */
export class LlmProviderError extends Error {
  readonly code: LlmErrorCode;
  readonly status?: number;
  constructor(code: LlmErrorCode, status?: number) {
    super(status ? `${code} (${status})` : code);
    this.name = "LlmProviderError";
    this.code = code;
    this.status = status;
  }
}

export interface GenerateRequest {
  system: string;
  user: string;
  temperature: number;
  timeoutSeconds: number;
}

export interface LlmProvider {
  /** "gemini", "ollama" or "backup". */
  readonly name: string;
  /** The pinned model string from the environment. */
  readonly model: string;
  /** The model's raw text answer. */
  generate(request: GenerateRequest): Promise<string>;
}

export type Env = Readonly<Record<string, string | undefined>>;
export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

const need = (env: Env, name: string): string => {
  const value = env[name]?.trim();
  if (!value) throw new LlmProviderError("not_configured");
  return value;
};

async function post(
  fetchImpl: FetchLike,
  url: string,
  headers: Record<string, string>,
  body: unknown,
  timeoutSeconds: number,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutSeconds * 1000),
    });
  } catch {
    // Not even the error's message: some runtimes put the URL in it.
    throw new LlmProviderError("network");
  }
  if (!response.ok) throw new LlmProviderError("http_error", response.status);
  try {
    return await response.json();
  } catch {
    throw new LlmProviderError("bad_response");
  }
}

const obj = (v: unknown): Record<string, unknown> | undefined =>
  v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;

function nonEmpty(text: string): string {
  if (!text.trim()) throw new LlmProviderError("empty");
  return text;
}

function gemini(env: Env, fetchImpl: FetchLike): LlmProvider {
  const key = need(env, "GEMINI_API_KEY");
  const model = need(env, "GEMINI_MODEL").replace(/^models\//, "");
  return {
    name: "gemini",
    model,
    async generate({ system, user, temperature, timeoutSeconds }) {
      const answer = obj(
        await post(
          fetchImpl,
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
          { "x-goog-api-key": key },
          {
            systemInstruction: { parts: [{ text: system }] },
            contents: [{ role: "user", parts: [{ text: user }] }],
            generationConfig: { temperature, responseMimeType: "application/json" },
          },
          timeoutSeconds,
        ),
      );
      if (obj(answer?.promptFeedback)?.blockReason) throw new LlmProviderError("blocked");
      const candidate = obj((answer?.candidates as unknown[] | undefined)?.[0]);
      const parts = obj(candidate?.content)?.parts;
      const text = Array.isArray(parts)
        ? parts.map((p) => (typeof obj(p)?.text === "string" ? (obj(p)!.text as string) : "")).join("")
        : "";
      if (!text.trim()) {
        // No text: the prompt was blocked, or the answer was stopped by a filter.
        const why = candidate?.finishReason;
        throw new LlmProviderError(why && why !== "STOP" && why !== "MAX_TOKENS" ? "blocked" : "empty");
      }
      return text;
    },
  };
}

function ollama(env: Env, fetchImpl: FetchLike): LlmProvider {
  const base = need(env, "OLLAMA_BASE_URL").replace(/\/+$/, "");
  const model = need(env, "OLLAMA_MODEL");
  return {
    name: "ollama",
    model,
    async generate({ system, user, temperature, timeoutSeconds }) {
      const answer = obj(
        await post(
          fetchImpl,
          `${base}/api/chat`,
          {},
          {
            model,
            messages: [
              { role: "system", content: system },
              { role: "user", content: user },
            ],
            stream: false,
            format: "json",
            options: { temperature },
          },
          timeoutSeconds,
        ),
      );
      const content = obj(answer?.message)?.content;
      if (typeof content !== "string") throw new LlmProviderError("bad_response");
      return nonEmpty(content);
    },
  };
}

function backup(env: Env, fetchImpl: FetchLike): LlmProvider {
  const key = need(env, "BACKUP_LLM_API_KEY");
  const base = need(env, "BACKUP_LLM_BASE_URL").replace(/\/+$/, "");
  const model = need(env, "BACKUP_LLM_MODEL");
  return {
    name: "backup",
    model,
    async generate({ system, user, temperature, timeoutSeconds }) {
      const answer = obj(
        await post(
          fetchImpl,
          `${base}/chat/completions`,
          { authorization: `Bearer ${key}` },
          {
            model,
            messages: [
              { role: "system", content: system },
              { role: "user", content: user },
            ],
            temperature,
            response_format: { type: "json_object" },
          },
          timeoutSeconds,
        ),
      );
      const content = obj(obj((answer?.choices as unknown[] | undefined)?.[0])?.message)?.content;
      if (typeof content !== "string") throw new LlmProviderError("bad_response");
      return nonEmpty(content);
    },
  };
}

const PROVIDERS = { gemini, ollama, backup } as const;
export type ProviderName = keyof typeof PROVIDERS;
export const PROVIDER_NAMES = Object.keys(PROVIDERS) as ProviderName[];

/** The provider named by LLM_PROVIDER (gemini | ollama | backup). Read on every call, so
 *  changing the environment variable is the whole switch. */
export function getProvider(
  env: Env = process.env,
  fetchImpl: FetchLike = (url, init) => fetch(url, init),
): LlmProvider {
  const name = (env.LLM_PROVIDER ?? "").trim().toLowerCase();
  // hasOwn, not `in`: "constructor" and "__proto__" are on every object and are not providers.
  if (!Object.hasOwn(PROVIDERS, name)) throw new LlmProviderError("not_configured");
  return PROVIDERS[name as ProviderName](env, fetchImpl);
}
