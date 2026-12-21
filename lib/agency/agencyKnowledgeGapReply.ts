/**
 * Agency knowledge-gap copy. Selected from conversationLanguage, never page language.
 */

export type AgencyKnowledgeGapLocale = "tr" | "en" | "de" | "nl" | "sv";

const COPY: Record<AgencyKnowledgeGapLocale, string> = {
  tr: "Bu bilgiyi şu anda sistemimizdeki klinik verilerinden güvenilir şekilde doğrulayamıyorum. Yanlış yönlendirmemek için klinik ekibinden teyit edilmesi gerekir.",
  en: "I cannot reliably verify this information from the clinic data currently in our system. To avoid misleading you, the clinic team needs to confirm it.",
  de: "Diese Information kann ich anhand der derzeit in unserem System vorhandenen Klinikdaten nicht zuverlässig bestätigen. Damit Sie nicht falsch informiert werden, muss das Klinikteam sie prüfen.",
  nl: "Ik kan deze informatie momenteel niet betrouwbaar bevestigen op basis van de kliniekgegevens in ons systeem. Om u niet verkeerd te informeren, moet het kliniekteam dit bevestigen.",
  sv: "Jag kan inte tillförlitligt bekräfta den här informationen utifrån klinikuppgifterna i vårt system just nu. För att inte vilseleda dig behöver klinikteamet bekräfta den.",
};

export function agencyKnowledgeGapLocale(locale?: string | null): AgencyKnowledgeGapLocale {
  const lang = String(locale || "tr").trim().toLowerCase().slice(0, 2);
  if (lang === "en" || lang === "de" || lang === "nl" || lang === "sv") return lang;
  return "tr";
}

export function formatAgencyKnowledgeGapReply(locale?: string | null): string {
  return COPY[agencyKnowledgeGapLocale(locale)];
}
