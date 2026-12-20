/**
 * Never invent clinic prices. Display only verified numeric clinic pricing.
 */

export interface GuardedPrice {
  subTreatmentName: string;
  treatmentName?: string;
  priceMin: number;
  priceMax: number;
  currency: string;
  duration: string;
  priceType: string;
}

function isPositiveAmount(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

export function guardMatchedPrices(
  prices: unknown,
  opts?: { showPriceRange?: boolean }
): GuardedPrice[] {
  if (opts?.showPriceRange === false) return [];
  if (!Array.isArray(prices)) return [];
  const out: GuardedPrice[] = [];
  for (const raw of prices) {
    if (!raw || typeof raw !== "object") continue;
    const p = raw as Record<string, unknown>;
    const min = Number(p.priceMin);
    const max = Number(p.priceMax);
    if (!isPositiveAmount(min) && !isPositiveAmount(max)) continue;
    const priceMin = isPositiveAmount(min) ? min : max;
    const priceMax = isPositiveAmount(max) ? max : min;
    if (!isPositiveAmount(priceMin) || !isPositiveAmount(priceMax)) continue;
    out.push({
      subTreatmentName: typeof p.subTreatmentName === "string" ? p.subTreatmentName : "",
      treatmentName: typeof p.treatmentName === "string" ? p.treatmentName : undefined,
      priceMin,
      priceMax,
      currency: typeof p.currency === "string" && p.currency.trim() ? p.currency : "EUR",
      duration: typeof p.duration === "string" ? p.duration : "",
      priceType: typeof p.priceType === "string" ? p.priceType : "range",
    });
  }
  return out;
}
