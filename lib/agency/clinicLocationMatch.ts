/**
 * City / Istanbul-side matching for agency clinics.
 * Used by rule dropdowns and automatic matching.
 */

import { clinicMatchingCategories } from "./treatmentTaxonomy";
import { resolveIstanbulSideFromText } from "./feelinhealthyConfig";

export function normalizeCityKey(raw?: string | null): string {
  const s = String(raw || "")
    .toLowerCase()
    .normalize("NFC")
    .replace(/i̇/g, "i")
    .replace(/ı/g, "i")
    .trim();
  if (!s) return "";
  if (s.includes("istanbul")) return "istanbul";
  if (s.includes("izmir")) return "izmir";
  if (s.includes("antalya") || s.includes("alanya")) return "antalya";
  if (s.includes("ankara")) return "ankara";
  if (s.includes("fethiye")) return "fethiye";
  if (s.includes("marmaris") || s.includes("bodrum") || s.includes("mugla") || s.includes("muğla")) {
    return "mugla";
  }
  if (s.includes("kocaeli") || s.includes("gebze")) return "kocaeli";
  return s.replace(/[^a-z0-9]+/g, "");
}

export function inferClinicIstanbulSide(clinic: any): "european" | "anatolian" | null {
  const explicit = String(clinic?.location?.side || clinic?.istanbulSide || clinic?.istanbul_side || "")
    .toLowerCase()
    .trim();
  if (explicit === "european" || explicit === "anatolian") return explicit;
  const blob = [
    clinic?.clinicName,
    clinic?.clinicSlug,
    clinic?.id,
    clinic?.location?.district,
    clinic?.location?.address,
    clinic?.locationDetails?.district,
    clinic?.locationDetails?.address,
  ]
    .filter(Boolean)
    .join(" ");
  const detected = resolveIstanbulSideFromText(blob);
  if (detected.side === "european" || detected.side === "anatolian") return detected.side;
  return null;
}

export function clinicMatchesCity(clinic: any, city?: string | null): boolean {
  const want = normalizeCityKey(city);
  if (!want || want === "any" || want === "farketmez" || want === "unsure") return true;
  const clinicCity = normalizeCityKey(
    clinic?.location?.city || clinic?.locationDetails?.city || clinic?.city
  );
  if (!clinicCity) return false;
  if (want === "mugla") {
    return clinicCity === "mugla" || clinicCity === "marmaris" || clinicCity === "bodrum" || clinicCity === "fethiye";
  }
  return clinicCity === want || clinicCity.includes(want) || want.includes(clinicCity);
}

export function clinicMatchesSide(
  clinic: any,
  city?: string | null,
  side?: string | null
): boolean {
  const wantCity = normalizeCityKey(city);
  if (wantCity && wantCity !== "istanbul") return true;
  const wantSide = String(side || "").toLowerCase();
  if (!wantSide || wantSide === "any" || wantSide === "unsure") return true;
  if (wantSide !== "european" && wantSide !== "anatolian") return true;
  const clinicCity = normalizeCityKey(clinic?.location?.city || clinic?.locationDetails?.city);
  if (clinicCity && clinicCity !== "istanbul") return true;
  const clinicSide = inferClinicIstanbulSide(clinic);
  if (!clinicSide) return true;
  return clinicSide === wantSide;
}

export function clinicMatchesCategory(clinic: any, category?: string | null): boolean {
  const want = String(category || "").trim();
  if (!want) return true;
  return clinicMatchingCategories(clinic).includes(want);
}

export function clinicEligibleForRule(
  clinic: any,
  rule: { treatmentBranch?: string; city?: string; side?: string }
): boolean {
  if (!clinic) return false;
  const status = String(clinic.status || "active").toLowerCase();
  if (status !== "active") return false;
  if (!clinicMatchesCategory(clinic, rule.treatmentBranch)) return false;
  if (!clinicMatchesCity(clinic, rule.city)) return false;
  if (!clinicMatchesSide(clinic, rule.city, rule.side)) return false;
  return true;
}

/** Patient-facing match score in the 79–92 card range. */
export function clinicCardScore(input: {
  clinic: any;
  category?: string | null;
  subTreatment?: string | null;
  city?: string | null;
  side?: string | null;
}): number {
  let score = 79;
  if (clinicMatchesCategory(input.clinic, input.category)) score += 6;
  const subs = Array.isArray(input.clinic?.subTreatments)
    ? input.clinic.subTreatments.map((s: unknown) => String(s).toLowerCase())
    : [];
  const wantSub = String(input.subTreatment || "").toLowerCase();
  if (wantSub && subs.some((s: string) => s.includes(wantSub) || wantSub.includes(s))) {
    score += 4;
  }
  if (clinicMatchesCity(input.clinic, input.city)) score += 2;
  if (clinicMatchesSide(input.clinic, input.city, input.side)) score += 1;
  const rating = Number(input.clinic?.rating);
  if (Number.isFinite(rating) && rating > 0) {
    score += Math.min(2, Math.round((rating / 5) * 2));
  }
  return Math.max(79, Math.min(92, score));
}
