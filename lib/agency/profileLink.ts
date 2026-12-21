/**
 * Public clinic profile URLs. Hide links that returned 404.
 */

function slugifyClinicName(raw?: string | null): string {
  return String(raw || "")
    .trim()
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function canonicalFeelinHealthyProfileUrl(clinic: {
  profileUrl?: string | null;
  clinicSlug?: string | null;
  clinicName?: string | null;
  id?: string | null;
}): string | null {
  const existing = String(clinic.profileUrl || "").trim();
  if (existing) return existing;
  const slug = slugifyClinicName(clinic.clinicSlug) || slugifyClinicName(clinic.clinicName);
  if (!slug) return null;
  return `https://www.feelinhealthy.com/medicalcenter/${slug}`;
}

export function visibleClinicProfileUrl(clinic: {
  profileUrl?: string | null;
  clinicSlug?: string | null;
  clinicName?: string | null;
  id?: string | null;
  profileLinkStatus?: number | null;
  profileLinkBroken?: boolean | null;
  showProfileLink?: boolean | null;
}): string | null {
  if (clinic.showProfileLink === false) return null;
  if (clinic.profileLinkBroken === true) return null;
  if (Number(clinic.profileLinkStatus) === 404) return null;
  return canonicalFeelinHealthyProfileUrl(clinic);
}
