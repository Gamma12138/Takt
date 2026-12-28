import type { Locale } from "../core/types";
import { en } from "./en";
import { type I18nKey, zh } from "./zh";

export type { I18nKey };

const DICTS: Record<Locale, Record<I18nKey, string>> = { zh, en };

export function detectLocale(): Locale {
  if (typeof navigator !== "undefined" && navigator.language?.toLowerCase().startsWith("zh")) {
    return "zh";
  }
  return "en";
}

export function t(
  locale: Locale,
  key: I18nKey,
  params?: Record<string, string | number>,
): string {
  let text = DICTS[locale][key] ?? DICTS.en[key] ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      text = text.replaceAll(`{${k}}`, String(v));
    }
  }
  return text;
}
