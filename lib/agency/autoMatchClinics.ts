/**
 * Default automatic clinic matching when an agency rule is empty.
 * Manual rules take precedence in resolveAgencyClinicRecommendations.
 */

import { clinicMatchingCategories } from "./treatmentTaxonomy";
import {
  clinicCardScore,
  clinicEligibleForRule,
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

  const ranked = [...eligible].sort((a, b) => {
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

  return {
    matching: ranked.slice(0, Math.max(1, input.maxClinics)),
    eligible: ranked,
  };
}

export function clinicHasCategory(clinic: any, category: string): boolean {
  return clinicMatchingCategories(clinic).includes(category);
}
