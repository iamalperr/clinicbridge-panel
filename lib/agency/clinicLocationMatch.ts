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
    clinic?.location?.city,
    clinic?.location?.district,
    clinic?.location?.address,
    clinic?.locationDetails?.city,
    clinic?.locationDetails?.district,
    clinic?.locationDetails?.address,
  ]
    .filter(Boolean)
    .join(" ");
  const clinicCity = normalizeCityKey(
    clinic?.location?.city || clinic?.locationDetails?.city || clinic?.city
  );
  if (clinicCity && clinicCity !== "istanbul" && clinicCity !== "kocaeli") return null;
  const detected = resolveIstanbulSideFromText(blob);
  if (detected.side === "european" || detected.side === "anatolian") return detected.side;
  const name = `${clinic?.clinicName || ""} ${clinic?.clinicSlug || ""} ${clinic?.id || ""}`.toLowerCase();
  if (/\bankara\b/.test(name)) return null;
  if (/(lokman|anadolu[- ]medical|anadolu saglik|anadolu sağlık|kurtkoy|kurtköy|gebze|orion|dis[- ]akademisi|diş akademisi|camlica|çamlıca)/i.test(name)) {
    return "anatolian";
  }
  if (/(bht|tema hastane|halkali|halkalı|nisantasi|nişantaşı|mecidiyekoy|mecidiyeköy|atakoy|ataköy|etiler)/i.test(name)) {
    return "european";
  }
  if (clinicCity === "kocaeli") return "anatolian";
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
  // Gebze / Kocaeli partner hospitals are treated as Istanbul-metro for FH matching.
  if (want === "istanbul") {
    return clinicCity === "istanbul" || clinicCity === "kocaeli";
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
  if (clinicCity && clinicCity !== "istanbul" && clinicCity !== "kocaeli") return true;
  const clinicSide = inferClinicIstanbulSide(clinic);
  // Unknown side must not silently satisfy a stated European/Anatolian preference.
  if (!clinicSide) return false;
  return clinicSide === wantSide;
}

export function clinicSidePreferenceMismatch(
  clinic: any,
  city?: string | null,
  side?: string | null
): boolean {
  const wantSide = String(side || "").toLowerCase();
  if (wantSide !== "european" && wantSide !== "anatolian") return false;
  if (normalizeCityKey(city) && normalizeCityKey(city) !== "istanbul") return false;
  const clinicSide = inferClinicIstanbulSide(clinic);
  return Boolean(clinicSide && clinicSide !== wantSide);
}

export function rankClinicsBySidePreference<T>(
  clinics: T[],
  city?: string | null,
  side?: string | null
): T[] {
  const preferred: T[] = [];
  const fallback: T[] = [];
  for (const clinic of clinics) {
    if (clinicMatchesSide(clinic, city, side)) preferred.push(clinic);
    else fallback.push(clinic);
  }
  return [...preferred, ...fallback];
}

export function sidePreferenceMismatchLabel(
  clinic: any,
  locale?: string | null
): string | null {
  const clinicSide = inferClinicIstanbulSide(clinic);
  if (!clinicSide) return null;
  const lang = String(locale || "tr").slice(0, 2);
  if (clinicSide === "anatolian") {
    if (lang === "en") return "Anatolian Side – outside your preference";
    if (lang === "nl") return "Anatolische kant – buiten uw voorkeur";
    if (lang === "de") return "Anatolische Seite – außerhalb Ihrer Präferenz";
    if (lang === "sv") return "Anatoliska sidan – utanför ditt önskemål";
    return "Anadolu Yakası – tercihinizin dışında";
  }
  if (lang === "en") return "European Side – outside your preference";
  if (lang === "nl") return "Europese kant – buiten uw voorkeur";
  if (lang === "de") return "Europäische Seite – außerhalb Ihrer Präferenz";
  if (lang === "sv") return "Europeiska sidan – utanför ditt önskemål";
  return "Avrupa Yakası – tercihinizin dışında";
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
