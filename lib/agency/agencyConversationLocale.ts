/**
 * Agency conversation locales for FeelinHealthy and other agency widgets.
 * Deterministic copy may fall back to English for de/nl/sv; Turkish is used only for tr.
 */

import {
  resolveConversationLocale,
  type LocaleResolutionParams,
} from "@/lib/conversation/conversationLanguagePolicy";

export const AGENCY_CONVERSATION_LOCALES = ["tr", "en", "de", "nl", "sv"] as const;
export type AgencyConversationLocale = (typeof AGENCY_CONVERSATION_LOCALES)[number];

export function normalizeAgencyConversationLocale(
  raw?: string | null
): AgencyConversationLocale | null {
  const code = String(raw || "")
    .trim()
    .toLowerCase()
    .slice(0, 2);
  return (AGENCY_CONVERSATION_LOCALES as readonly string[]).includes(code)
    ? (code as AgencyConversationLocale)
    : null;
}

export function agencyTurnLocale(
  ...candidates: Array<string | null | undefined>
): AgencyConversationLocale {
  for (const candidate of candidates) {
    const normalized = normalizeAgencyConversationLocale(candidate);
    if (normalized) return normalized;
  }
  return "tr";
}

export function isTurkishAgencyLocale(locale?: string | null): boolean {
  return agencyTurnLocale(locale) === "tr";
}

/** Non-Turkish locales use English when a dedicated string is missing. */
export function agencyCopyFallbackLocale(locale?: string | null): "tr" | "en" {
  return isTurkishAgencyLocale(locale) ? "tr" : "en";
}

export function resolveAgencyConversationLocale(
  params: LocaleResolutionParams
): AgencyConversationLocale {
  const resolved = resolveConversationLocale(params);
  return (
    normalizeAgencyConversationLocale(resolved) ||
    normalizeAgencyConversationLocale(params.clinicDefaultLocale) ||
    "tr"
  );
}

/** Canonical session language: conversationLanguage wins over the legacy `language` alias. */
export function readAgencyConversationLanguage(session?: {
  conversationLanguage?: string | null;
  language?: string | null;
} | null): AgencyConversationLocale | null {
  return (
    normalizeAgencyConversationLocale(session?.conversationLanguage) ||
    normalizeAgencyConversationLocale(session?.language)
  );
}

export function persistAgencyConversationLanguage<T extends object>(
  session: T,
  locale: string
): T & { conversationLanguage: AgencyConversationLocale; language: AgencyConversationLocale } {
  const normalized = agencyTurnLocale(locale);
  return {
    ...session,
    conversationLanguage: normalized,
    language: normalized,
  };
}
