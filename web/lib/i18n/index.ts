import en from './en.json';
import sw from './sw.json';

// Every user-facing string lives in en.json and sw.json (CLAUDE.md). Never hard-code UI text.
export const LANGS = ['en', 'sw'] as const;
export type Lang = (typeof LANGS)[number];
export type MessageKey = keyof typeof en;

// Typing sw against en's keys makes a missing Kiswahili string a compile error too.
const MESSAGES: Record<Lang, Record<MessageKey, string>> = { en, sw };

export function t(lang: Lang, key: MessageKey): string {
  return MESSAGES[lang][key];
}
