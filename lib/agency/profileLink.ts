/**
 * Public clinic profile URLs. Hide links that returned 404.
 * Turkish letters are transliterated; they are never stripped from slugs.
 */

const TURKISH_SLUG_MAP: Array<[RegExp, string]> = [
  [/İ/g, "i"],
  [/I/g, "i"],
  [/ı/g, "i"],
  [/Ş/g, "s"],
  [/ş/g, "s"],
  [/Ğ/g, "g"],
  [/ğ/g, "g"],
  [/Ü/g, "u"],
  [/ü/g, "u"],
  [/Ö/g, "o"],
  [/ö/g, "o"],
  [/Ç/g, "c"],
  [/ç/g, "c"],
];

export function slugifyClinicName(raw?: string | null): string {
  let text = String(raw || "").trim();
  for (const [pattern, replacement] of TURKISH_SLUG_MAP) {
    text = text.replace(pattern, replacement);
  }
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function trimUrl(value?: string | null): string {
  return String(value || "").trim();
}

export function slugFromProfileUrl(url?: string | null): string {
  const raw = trimUrl(url).replace(/\/$/, "");
  if (!raw) return "";
  const parts = raw.split("/");
  return parts[parts.length - 1] || "";
}

export function isFeelinHealthyProfileUrl(url?: string | null): boolean {
  return /feelinhealthy\.com\/medicalcenter\//i.test(trimUrl(url));
}

export interface ClinicProfileSource {
  profileUrl?: string | null;
  clinicSlug?: string | null;
  clinicName?: string | null;
  id?: string | null;
  externalSourceUrl?: string | null;
  canonicalSourceUrl?: string | null;
  profileLinkStatus?: number | null;
  profileLinkBroken?: boolean | null;
  showProfileLink?: boolean | null;
}

/** Checker order: source URLs first, stored profileUrl only when both are missing. */
export function preferredClinicProfileCheckUrl(clinic: ClinicProfileSource): string | null {
  const external = trimUrl(clinic.externalSourceUrl);
  if (external) return external;
  const canonical = trimUrl(clinic.canonicalSourceUrl);
  if (canonical) return canonical;
  return canonicalFeelinHealthyProfileUrl(clinic);
}

/**
 * Repair a stripped/broken stored profileUrl from the clinic source URL.
 * Returns null when no repair is needed.
 */
export function repairedClinicProfileUrl(clinic: ClinicProfileSource): string | null {
  const source = trimUrl(clinic.externalSourceUrl) || trimUrl(clinic.canonicalSourceUrl);
  if (!source || !isFeelinHealthyProfileUrl(source)) return null;
  const current = trimUrl(clinic.profileUrl);
  const sourceSlug = slugFromProfileUrl(source);
  const currentSlug = slugFromProfileUrl(current);
  if (current && currentSlug === sourceSlug) return null;
  return source;
}

export function canonicalFeelinHealthyProfileUrl(clinic: ClinicProfileSource): string | null {
  const existing = trimUrl(clinic.profileUrl);
  if (existing) return existing;
  const slug =
    slugifyClinicName(clinic.clinicSlug) ||
    slugifyClinicName(clinic.clinicName);
  if (!slug) return null;
  return `https://www.feelinhealthy.com/medicalcenter/${slug}`;
}

export function visibleClinicProfileUrl(clinic: ClinicProfileSource): string | null {
  if (clinic.showProfileLink === false) return null;
  if (clinic.profileLinkBroken === true) return null;
  if (Number(clinic.profileLinkStatus) === 404) return null;
  return canonicalFeelinHealthyProfileUrl(clinic);
}
