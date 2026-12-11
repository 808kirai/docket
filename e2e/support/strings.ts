// The English strings, read from web/lib/i18n/en.json, so the specs use the words the app shows. A missing key
// fails at once, with its name, instead of matching nothing.
import { readFileSync } from "node:fs";
import path from "node:path";

const messages: Record<string, string> = JSON.parse(
  readFileSync(path.resolve(__dirname, "..", "..", "web", "lib", "i18n", "en.json"), "utf8"),
);

export function en(key: string): string {
  const value = messages[key];
  if (!value) throw new Error(`No English string for ${key} in web/lib/i18n/en.json`);
  return value;
}

// The Kiswahili strings, read from web/lib/i18n/sw.json. Use this on any path that runs under /sw.
const kiswahili: Record<string, string> = JSON.parse(
  readFileSync(path.resolve(__dirname, "..", "..", "web", "lib", "i18n", "sw.json"), "utf8"),
);

export function sw(key: string): string {
  const value = kiswahili[key];
  if (!value) throw new Error(`No Kiswahili string for ${key} in web/lib/i18n/sw.json`);
  return value;
}
