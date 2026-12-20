/**
 * Derive lead urgency from real signals. Unknown → unspecified (stored as "low"
 * is avoided; UI maps unspecified separately).
 */

export type DerivedLeadUrgency = "low" | "medium" | "high" | "emergency" | "unspecified";

const HIGH_PHRASES = [
  "acil",
  "urgent",
  "asap",
  "hemen",
  "immediately",
  "this week",
  "bu hafta",
  "yarin",
  "yarın",
  "tomorrow",
  "today",
  "bugun",
  "bugün",
  "emergency",
];

const LOW_PHRASES = [
  "acil degil",
  "acil değil",
  "no rush",
  "not urgent",
  "ileride",
  "later",
  "next year",
  "gelecek yil",
  "gelecek yıl",
];

function daysUntil(travelDate?: string | null): number | null {
  const raw = String(travelDate || "").trim();
  if (!raw) return null;
  const parsed = Date.parse(raw);
  if (!Number.isFinite(parsed)) return null;
  return Math.round((parsed - Date.now()) / (24 * 60 * 60 * 1000));
}

export function deriveLeadUrgency(input: {
  travelDate?: string | null;
  message?: string | null;
  explicit?: string | null;
}): DerivedLeadUrgency {
  const explicit = String(input.explicit || "").toLowerCase().trim();
  if (explicit === "emergency" || explicit === "high" || explicit === "low") {
    return explicit;
  }

  const text = String(input.message || "").toLowerCase();
  if (LOW_PHRASES.some((p) => text.includes(p))) return "low";
  if (HIGH_PHRASES.some((p) => text.includes(p))) {
    if (text.includes("acil") && (text.includes("agr") || text.includes("ağr") || text.includes("pain"))) {
      return "emergency";
    }
    return "high";
  }

  const days = daysUntil(input.travelDate);
  if (days !== null) {
    if (days <= 7) return "high";
    if (days <= 30) return "medium";
    if (days > 90) return "low";
    return "medium";
  }

  return "unspecified";
}

export function persistableUrgency(value: DerivedLeadUrgency): "low" | "medium" | "high" | "emergency" | "unspecified" {
  return value;
}
