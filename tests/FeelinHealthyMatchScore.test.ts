import { describe, expect, it } from "vitest";
import { clinicCardScore } from "../lib/agency/clinicLocationMatch";

const strong = {
  id: "strong",
  clinicName: "Strong European Aesthetic",
  treatmentCategories: ["aesthetic_surgery"],
  subTreatments: ["rhinoplasty"],
  supportedLanguages: ["nl", "en", "tr"],
  rating: 4.9,
  priority: 1,
  location: { city: "İstanbul", district: "Nişantaşı" },
};

const medium = {
  id: "medium",
  clinicName: "Medium European Aesthetic",
  treatmentCategories: ["aesthetic_surgery"],
  subTreatments: ["liposuction"],
  supportedLanguages: ["en", "tr"],
  rating: 4.1,
  priority: 3,
  location: { city: "İstanbul", district: "Şişli" },
};

const weak = {
  id: "weak",
  clinicName: "Weak Fallback Aesthetic",
  treatmentCategories: ["aesthetic_surgery"],
  supportedLanguages: ["tr"],
  rating: 3.2,
  priority: 5,
  location: { city: "İstanbul", district: "Kurtköy" },
};

describe("FeelinHealthy clinic match scores", () => {
  it("returns different scores for clinics with different signals", () => {
    const input = {
      category: "aesthetic_surgery",
      subTreatment: "rhinoplasty",
      city: "istanbul",
      side: "european",
      language: "nl",
    };
    const scores = [strong, medium, weak].map((clinic) =>
      clinicCardScore({ clinic, ...input })
    );
    expect(new Set(scores).size).toBe(3);
    expect(scores[0]).toBeGreaterThan(scores[1]);
    expect(scores[1]).toBeGreaterThan(scores[2]);
  });

  it("hides the percentage when the score cannot be computed", () => {
    expect(clinicCardScore({ clinic: strong })).toBe(0);
    expect(clinicCardScore({ clinic: null, category: "aesthetic_surgery" })).toBe(0);
  });
});
