/**
 * Patient-facing agency contact and public demo stats.
 * Notification recipients stay private and are never used as patient contact.
 */

const PLATFORM_CONTACT_RE = /@clinicbridge-ai\.com$/i;

function trimOrNull(value: unknown): string | null {
  const text = String(value ?? "").trim();
  return text || null;
}

export function isPlatformContactEmail(email?: string | null): boolean {
  return PLATFORM_CONTACT_RE.test(String(email || "").trim());
}

export function resolvePublicAgencyContact(agencyData: any): {
  contactEmail: string | null;
  whatsapp: string | null;
} {
  const settings = agencyData?.settings || {};
  const patientEmail = trimOrNull(
    settings.patientContactEmail || agencyData?.patientContactEmail
  );
  const legacyEmail = trimOrNull(agencyData?.contactEmail);
  const contactEmail =
    patientEmail || (legacyEmail && !isPlatformContactEmail(legacyEmail) ? legacyEmail : null);
  const whatsapp = trimOrNull(
    settings.whatsapp || settings.patientWhatsapp || agencyData?.whatsapp
  );
  return { contactEmail, whatsapp };
}

export function agencySupportedLanguages(
  agencyData: any,
  fallback: string[] = ["en"]
): string[] {
  const langs = Array.isArray(agencyData?.supportedLanguages)
    ? agencyData.supportedLanguages.map((lang: unknown) => String(lang || "").trim()).filter(Boolean)
    : [];
  return langs.length > 0 ? langs : fallback;
}

export function resolveDemoPublicStats(agencyData: any): {
  satisfaction: string | null;
  countries: string | null;
  savings: string | null;
} {
  const settings = agencyData?.settings || {};
  return {
    satisfaction: trimOrNull(settings.demoSatisfaction ?? agencyData?.demoSatisfaction),
    countries: trimOrNull(settings.demoCountries ?? agencyData?.demoCountries),
    savings: trimOrNull(settings.demoSavings ?? agencyData?.demoSavings),
  };
}
