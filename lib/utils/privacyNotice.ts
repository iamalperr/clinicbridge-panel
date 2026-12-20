/**
 * privacyNotice.ts
 *
 * Privacy notice URL validation, structured consent model, and security sanitization.
 */

export interface StructuredConsentData {
  consentTextBeforeLink: string;
  privacyNoticeLabel: string;
  privacyNoticeUrl: string | null;
  consentTextAfterLink: string;
  rawFallbackText: string;
  isValidUrl: boolean;
}

const ALLOWED_PROTOCOLS = new Set(["https:", "http:"]);

/**
 * Validates and sanitizes a privacy notice URL.
 * Only allows http and https protocols.
 * Rejects javascript:, data:, file:, etc.
 */
export function validatePrivacyNoticeUrl(url?: string | null): string | null {
  if (!url || typeof url !== "string") return null;
  const trimmed = url.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
      console.warn(`[Security Warning] Blocked unsafe privacyNoticeUrl protocol: ${parsed.protocol}`);
      return null;
    }
    return parsed.toString();
  } catch {
    console.warn(`[Config Warning] Invalid privacyNoticeUrl format: "${trimmed}"`);
    return null;
  }
}

/**
 * Builds structured consent data for an agency and locale.
 * Sourced dynamically from agency configuration or FeelinHealthy defaults.
 */
export function getStructuredConsentData(
  agencyConfig?: any,
  lang: string = "tr"
): StructuredConsentData {
  const isEn = lang.toLowerCase().startsWith("en");

  // Specifically check for feelinhealthy or fallback to feelinhealthy kvkk URL
  const isFeelinHealthy = agencyConfig?.slug === "feelinhealthy" || agencyConfig?.id === "feelinhealthy" || !agencyConfig;
  
  let candidateUrl = isEn
    ? (agencyConfig?.privacySettings?.noticeUrlEn || agencyConfig?.privacySettings?.privacyNoticeUrlEn)
    : (agencyConfig?.privacySettings?.noticeUrlTr || agencyConfig?.privacySettings?.privacyNoticeUrlTr);

  if (!candidateUrl || candidateUrl.includes("clinicbridge-ai.com/privacy")) {
    candidateUrl = isFeelinHealthy ? "https://www.feelinhealthy.com/kvkk" : (agencyConfig?.privacyUrl || agencyConfig?.privacyNoticeUrl || "https://www.feelinhealthy.com/kvkk");
  }

  const validatedUrl = validatePrivacyNoticeUrl(candidateUrl || "https://www.feelinhealthy.com/kvkk");

  const locale = lang.toLowerCase().slice(0, 2);
  if (isEn || locale === "de" || locale === "nl" || locale === "sv") {
    const copy = {
      en: {
        label: "privacy notice",
        before: "To list clinics that match your criteria and evaluate your request, we need your consent to process the personal and health-related information you provide. You can review the ",
        after: " before continuing.",
      },
      de: {
        label: "Datenschutzhinweis",
        before: "Damit wir Kliniken listen können, die Ihren Kriterien entsprechen, und Ihre Anfrage prüfen können, benötigen wir Ihre Einwilligung zur Verarbeitung der von Ihnen angegebenen persönlichen und gesundheitsbezogenen Daten. Sie können den ",
        after: " lesen, bevor Sie fortfahren.",
      },
      nl: {
        label: "privacyverklaring",
        before: "Om klinieken te tonen die bij uw criteria passen en uw verzoek te beoordelen, hebben we uw toestemming nodig om de persoonlijke en gezondheidsgegevens te verwerken die u deelt. U kunt de ",
        after: " bekijken voordat u verdergaat.",
      },
      sv: {
        label: "integritetsmeddelandet",
        before: "För att lista kliniker som matchar dina kriterier och bedöma din förfrågan behöver vi ditt samtycke till att behandla de person- och hälsouppgifter du lämnar. Du kan läsa ",
        after: " innan du fortsätter.",
      },
    }[isEn ? "en" : locale] as { label: string; before: string; after: string };
    const privacyNoticeLabel = agencyConfig?.privacySettings?.privacyNoticeLabelEn || agencyConfig?.privacyNoticeLabelEn || copy.label;
    const consentTextBeforeLink = copy.before;
    const consentTextAfterLink = copy.after;
    const rawFallbackText = `${copy.before}${privacyNoticeLabel}${copy.after}`;

    return {
      consentTextBeforeLink,
      privacyNoticeLabel,
      privacyNoticeUrl: validatedUrl,
      consentTextAfterLink,
      rawFallbackText,
      isValidUrl: validatedUrl !== null
    };
  }

  const privacyNoticeLabel = agencyConfig?.privacySettings?.privacyNoticeLabelTr || agencyConfig?.privacyNoticeLabelTr || "Aydınlatma metnini";
  const consentTextBeforeLink = "Kriterlerinize uyan klinikleri listeleyebilmemiz ve talebinizi değerlendirebilmemiz için paylaşacağınız kişisel ve sağlıkla ilgili verileri işlememize yönelik onayınıza ihtiyaç duyuyoruz. ";
  const consentTextAfterLink = " inceleyerek devam edebilirsiniz.";
  const rawFallbackText = `Kriterlerinize uyan klinikleri listeleyebilmemiz ve talebinizi değerlendirebilmemiz için paylaşacağınız kişisel ve sağlıkla ilgili verileri işlememize yönelik onayınıza ihtiyaç duyuyoruz. ${privacyNoticeLabel} inceleyerek devam edebilirsiniz.`;

  return {
    consentTextBeforeLink,
    privacyNoticeLabel,
    privacyNoticeUrl: validatedUrl,
    consentTextAfterLink,
    rawFallbackText,
    isValidUrl: validatedUrl !== null
  };
}
