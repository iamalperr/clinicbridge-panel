/**
 * Host comparison for widget domain allow-lists.
 * Strips protocol, leading www., port, path and a trailing slash, then compares hosts.
 * feelinhealthy.com and www.feelinhealthy.com are the same host.
 */

export function normalizeHost(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== "string") return null;
  let value = raw.trim().toLowerCase();
  if (!value) return null;
  value = value.replace(/^[a-z][a-z0-9+.-]*:\/\//, "");
  value = value.split("/")[0] ?? "";
  value = value.split("?")[0] ?? "";
  value = value.split("#")[0] ?? "";
  value = value.split(":")[0] ?? "";
  value = value.replace(/\.$/, "");
  if (value.startsWith("www.")) value = value.slice(4);
  if (!value || value.length > 253 || !/^[a-z0-9.-]+$/.test(value)) return null;
  if (value.startsWith(".") || value.endsWith(".") || value.includes("..")) return null;
  return value;
}

/** True when the request host matches any allowed entry after normalization. Empty allow-list means unrestricted. */
export function hostAllowed(
  requestHost: string | null | undefined,
  allowed: Array<string | null | undefined> | null | undefined
): boolean {
  const list = (allowed || []).map((item) => normalizeHost(item)).filter((item): item is string => Boolean(item));
  if (list.length === 0) return true;
  const host = normalizeHost(requestHost);
  if (!host) return false;
  return list.some((allowedHost) => host === allowedHost || host.endsWith(`.${allowedHost}`));
}

export function normalizeHostList(values: Array<string | null | undefined>): string[] {
  const out: string[] = [];
  for (const value of values) {
    const host = normalizeHost(value);
    if (host && !out.includes(host)) out.push(host);
  }
  return out;
}
