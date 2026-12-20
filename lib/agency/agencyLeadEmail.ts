/**
 * FeelinHealthy agency lead-tracking email subject and body helpers.
 * Agency mail may include patient contact (agency is data controller).
 * Clinic mail must use clinicFacingQuote instead.
 */

import { formatCountryLabel } from "./countryIso";
import { formatCategoryLabel } from "./treatmentTaxonomy";

export function buildAgencyLeadRef(leadId: string): string {
  const compact = String(leadId || "")
    .replace(/[^a-zA-Z0-9]/g, "")
    .slice(-6)
    .toUpperCase();
  return compact || "UNKNOWN";
}

export function buildAgencyLeadEmailSubject(input: {
  leadId: string;
  statusLabel: string;
  treatment?: string | null;
  country?: string | null;
  locale?: string;
}): string {
  const ref = buildAgencyLeadRef(input.leadId);
  const treatment = formatCategoryLabel(input.treatment || "", input.locale || "tr");
  const country = formatCountryLabel(input.country, input.locale || "tr");
  return `[FH-${ref}] ${input.statusLabel} – ${treatment} – ${country}`;
}

export function summarizeConversation(raw?: string | null, maxLines = 5): string {
  const lines = String(raw || "")
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return "";
  return lines.slice(0, maxLines).join("\n");
}
