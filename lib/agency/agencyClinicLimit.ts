/**
 * Agency-configurable clinic recommendation / quote-selection limit.
 * Default is 3 so patients can compare more than one clinic.
 */

export const DEFAULT_AGENCY_CLINIC_LIMIT = 3;
export const PLATFORM_CLINIC_LIMIT_CEILING = 5;

export function resolveAgencyClinicLimit(input?: {
  matchingMaxClinics?: number | null;
  settingsMaxClinics?: number | null;
  requested?: number | null;
}): number {
  const candidates = [
    input?.requested,
    input?.matchingMaxClinics,
    input?.settingsMaxClinics,
    DEFAULT_AGENCY_CLINIC_LIMIT,
  ];
  for (const raw of candidates) {
    const n = Number(raw);
    if (Number.isFinite(n) && n > 0) {
      return Math.min(Math.max(1, Math.round(n)), PLATFORM_CLINIC_LIMIT_CEILING);
    }
  }
  return DEFAULT_AGENCY_CLINIC_LIMIT;
}
