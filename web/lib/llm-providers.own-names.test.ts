import { describe, it, expect } from "vitest";
import { getProvider, LlmProviderError } from "./llm-providers";

// LLM_PROVIDER names a provider. A name that merely exists on every JavaScript object
// ("constructor", "toString", "__proto__") is not one.
describe("getProvider: only the three providers are providers", () => {
  it.each([
    "constructor",
    "CONSTRUCTOR",
    "tostring",
    "valueof",
    "hasownproperty",
    "isprototypeof",
    "propertyisenumerable",
    "tolocalestring",
    "__proto__",
    "__defineGetter__",
    "toString",
  ])("%s is not_configured", (name) => {
    expect(() => getProvider({ LLM_PROVIDER: name })).toThrow(LlmProviderError);
    try {
      getProvider({ LLM_PROVIDER: name });
    } catch (e) {
      expect((e as LlmProviderError).code).toBe("not_configured");
    }
  });
});
