/**
 * Default automatic clinic matching when an agency rule is empty.
 * Manual rules take precedence in resolveAgencyClinicRecommendations.
 */

import { clinicMatchingCategories } from "./treatmentTaxonomy";
import {
  clinicCardScore,
  clinicEligibleForRule,
  clinicMatchesCategory,
  clinicMatchesCity,
  clinicMatchesSide,
  rankClinicsBySidePreference,
} from "./clinicLocationMatch";

export function autoMatchClinics(input: {
  category: string;
  city?: string | null;
  side?: string | null;
  subTreatment?: string | null;
  availableClinics: any[];
  maxClinics: number;
  excludeIds?: ReadonlySet<string>;
}): { matching: any[]; eligible: any[] } {
  const exclude = input.excludeIds;
  const eligible = (input.availableClinics || []).filter((clinic) => {
    if (!clinic) return false;
    const id = String(clinic.id || "");
    if (exclude?.has(id)) return false;
    return clinicEligibleForRule(clinic, {
      treatmentBranch: input.category,
      city: input.city || undefined,
      side: input.side || undefined,
    });
  });

  const rank = (list: any[]) =>
    [...list].sort((a, b) => {
      const scoreDiff =
        clinicCardScore({
          clinic: b,
          category: input.category,
          subTreatment: input.subTreatment,
          city: input.city,
          side: input.side,
        }) -
        clinicCardScore({
          clinic: a,
          category: input.category,
          subTreatment: input.subTreatment,
          city: input.city,
          side: input.side,
        });
      if (scoreDiff !== 0) return scoreDiff;
      const prio = Number(a.priority || 99) - Number(b.priority || 99);
      if (prio !== 0) return prio;
      return String(a.clinicName || a.id).localeCompare(String(b.clinicName || b.id));
    });

  const preferred = rank(eligible);
  const maxClinics = Math.max(1, input.maxClinics);
  let matching = preferred.slice(0, maxClinics);

  // Only fill from the other Istanbul side when the requested side has no clinic.
  if (matching.length === 0) {
    const fallback = rank(
      (input.availableClinics || []).filter((clinic) => {
        if (!clinic) return false;
        const id = String(clinic.id || "");
        if (exclude?.has(id)) return false;
        const status = String(clinic.status || "active").toLowerCase();
        if (status !== "active") return false;
        if (!clinicMatchesCategory(clinic, input.category)) return false;
        if (!clinicMatchesCity(clinic, input.city)) return false;
        return !clinicMatchesSide(clinic, input.city, input.side);
      })
    );
    matching = fallback.slice(0, maxClinics);
  }

  return {
    matching: rankClinicsBySidePreference(matching, input.city, input.side),
    eligible: preferred,
  };
}

export function clinicHasCategory(clinic: any, category: string): boolean {
  return clinicMatchingCategories(clinic).includes(category);
}
