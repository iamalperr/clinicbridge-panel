/** Known internal test identities. Mark isTest; never delete. */

const TEST_NAMES = [
  "alper özgul",
  "alper ozgul",
  "barış çulha",
  "baris culha",
  "test demo",
];
const TEST_EMAILS = ["info@clinicbridge-ai.com", "barisculha@gmail.com"];

function fold(value?: string | null): string {
  return String(value || "")
    .trim()
    .toLocaleLowerCase("tr-TR")
    .normalize("NFC")
    .replace(/i̇/g, "i")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ı/g, "i")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c");
}

export function isDemoOriginUrl(sourceUrl?: string | null): boolean {
  const raw = String(sourceUrl || "").trim();
  if (!raw) return false;
  try {
    const path = raw.includes("://") ? new URL(raw).pathname : raw.split("?")[0];
    return path === "/demo" || path.startsWith("/demo/");
  } catch {
    return /\/demo(\/|$|\?)/.test(raw);
  }
}

export function isKnownTestLead(lead: {
  patientName?: string | null;
  patientEmail?: string | null;
  isTest?: boolean | null;
  sourceUrl?: string | null;
}): boolean {
  if (lead.isTest === true) return true;
  if (isDemoOriginUrl(lead.sourceUrl)) return true;
  const email = fold(lead.patientEmail);
  if (email && TEST_EMAILS.includes(email)) return true;
  const name = fold(lead.patientName);
  return TEST_NAMES.some((n) => name === n || name.includes(n));
}
