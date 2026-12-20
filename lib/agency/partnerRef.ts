/**
 * Partner referral capture. Parameter names are configurable per agency.
 */

export const DEFAULT_PARTNER_REF_PARAMS = ["ref", "partner", "utm_source"] as const;
export const PARTNER_REF_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const PARTNER_REF_STORAGE_KEY = "cb_partner_ref";

export function readPartnerRefFromSearch(
  search: string,
  paramNames: readonly string[] = DEFAULT_PARTNER_REF_PARAMS
): string | null {
  const raw = String(search || "");
  const query = raw.startsWith("?") ? raw.slice(1) : raw;
  const params = new URLSearchParams(query);
  for (const name of paramNames) {
    const value = String(params.get(name) || "").trim();
    if (value) return value.slice(0, 120);
  }
  return null;
}

export function serializePartnerRefCookie(value: string, now = Date.now()): string {
  return JSON.stringify({ v: value, exp: now + PARTNER_REF_TTL_MS });
}

export function parsePartnerRefCookie(raw: string | null | undefined, now = Date.now()): string | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.v !== "string") return null;
    if (typeof parsed.exp === "number" && parsed.exp < now) return null;
    const value = parsed.v.trim();
    return value ? value.slice(0, 120) : null;
  } catch {
    return null;
  }
}
