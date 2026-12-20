import { describe, expect, it } from "vitest";
import { resolveAgencyClinicLimit, DEFAULT_AGENCY_CLINIC_LIMIT } from "../lib/agency/agencyClinicLimit";
import { autoMatchClinics } from "../lib/agency/autoMatchClinics";
import { clinicEligibleForRule } from "../lib/agency/clinicLocationMatch";
import { resolveAgencyClinicRecommendations } from "../lib/agency/agencyMatchingRules";
import { FEELINHEALTHY_CONFIG } from "../lib/agency/feelinhealthyConfig";
import { guardMatchedPrices } from "../lib/agency/priceDisplayGuard";
import { buildClinicFacingQuotePayload, clinicFacingQuoteContainsContact } from "../lib/agency/clinicFacingQuote";
import { buildAgencyLeadEmailSubject } from "../lib/agency/agencyLeadEmail";
import { normalizeCountryToIso, formatCountryLabel } from "../lib/agency/countryIso";
import { deriveLeadUrgency } from "../lib/agency/leadUrgency";
import { isMedicalAdviceQuestion } from "../lib/agency/medicalAdviceGuard";
import { visibleClinicProfileUrl } from "../lib/agency/profileLink";
import { isKnownTestLead } from "../lib/agency/testLead";
import { getAvailableCitiesForTreatment } from "../lib/agency/feelinhealthyConfig";
import { buildClinicQuoteNotificationContent } from "../lib/services/agencyQuoteNotificationContent";

const dentalEurope = {
  id: "dental-eu",
  clinicName: "Dental Europe",
  status: "active",
  treatmentCategories: ["dental"],
  location: { city: "İstanbul", district: "Şişli" },
  clinicSlug: "dental-europe-sisli",
};
const aestheticEurope = {
  id: "aes-eu",
  clinicName: "Aesthetic Europe",
  status: "active",
  treatmentCategories: ["aesthetic_surgery"],
  location: { city: "İstanbul", district: "Nişantaşı" },
};
const dentalIzmir = {
  id: "dental-izmir",
  clinicName: "Dental Izmir",
  status: "active",
  treatmentCategories: ["dental"],
  location: { city: "İzmir" },
};

describe("agency clinic limit and auto match", () => {
  it("defaults to 3 and FeelinHealthy guest limit is 3", () => {
    expect(DEFAULT_AGENCY_CLINIC_LIMIT).toBe(3);
    expect(resolveAgencyClinicLimit({})).toBe(3);
    expect(FEELINHEALTHY_CONFIG.maxGuestClinics).toBe(3);
  });

  it("filters rule dropdown clinics by category and city/side", () => {
    expect(
      clinicEligibleForRule(dentalEurope, {
        treatmentBranch: "aesthetic_surgery",
        city: "istanbul",
        side: "european",
      })
    ).toBe(false);
    expect(
      clinicEligibleForRule(aestheticEurope, {
        treatmentBranch: "aesthetic_surgery",
        city: "istanbul",
        side: "european",
      })
    ).toBe(true);
    expect(
      clinicEligibleForRule(dentalIzmir, {
        treatmentBranch: "dental",
        city: "istanbul",
        side: "european",
      })
    ).toBe(false);
  });

  it("auto-matches when the rule is empty and prefers manual rules", () => {
    const auto = resolveAgencyClinicRecommendations({
      category: "aesthetic_surgery",
      city: "istanbul",
      side: "european",
      availableClinics: [dentalEurope, aestheticEurope, dentalIzmir],
      agencyRules: [
        {
          id: "aesthetic_surgery__istanbul__european",
          agencyId: "feelinhealthy",
          treatmentBranch: "aesthetic_surgery",
          city: "istanbul",
          side: "european",
          clinicIds: [],
          enabled: true,
          schemaVersion: 1,
          source: "agency_ui",
        },
      ],
      agencySlug: "feelinhealthy",
    });
    expect(auto.source).toBe("auto_match");
    expect(auto.matchingCuratedClinics.map((c) => c.id)).toEqual(["aes-eu"]);
    expect(auto.matchingCuratedClinics.map((c) => c.id)).not.toContain("dental-eu");

    const manual = resolveAgencyClinicRecommendations({
      category: "dental",
      city: "istanbul",
      side: "european",
      availableClinics: [dentalEurope, aestheticEurope],
      agencyRules: [
        {
          id: "dental__istanbul__european",
          agencyId: "feelinhealthy",
          treatmentBranch: "dental",
          city: "istanbul",
          side: "european",
          clinicIds: ["dental-eu"],
          enabled: true,
          schemaVersion: 1,
          source: "agency_ui",
        },
      ],
      agencySlug: "feelinhealthy",
    });
    expect(manual.source).toBe("agency_dynamic");
    expect(manual.matchingCuratedClinics.map((c) => c.id)).toEqual(["dental-eu"]);

    const filled = resolveAgencyClinicRecommendations({
      category: "aesthetic_surgery",
      city: "istanbul",
      side: "european",
      availableClinics: [
        aestheticEurope,
        { ...aestheticEurope, id: "aes-eu-2", clinicName: "Aesthetic Europe 2" },
        dentalEurope,
      ],
      agencyRules: [
        {
          id: "aesthetic_surgery__istanbul__european",
          agencyId: "feelinhealthy",
          treatmentBranch: "aesthetic_surgery",
          city: "istanbul",
          side: "european",
          clinicIds: ["aes-eu"],
          enabled: true,
          schemaVersion: 1,
          source: "agency_ui",
        },
      ],
      agencySlug: "feelinhealthy",
      maxClinics: 3,
    });
    expect(filled.matchingCuratedClinics[0]?.id).toBe("aes-eu");
    expect(filled.matchingCuratedClinics.map((c) => c.id)).toContain("aes-eu-2");
    expect(filled.matchingCuratedClinics.map((c) => c.id)).not.toContain("dental-eu");
  });

  it("includes no-preference city option", () => {
    const cities = getAvailableCitiesForTreatment("dental", [dentalEurope, dentalIzmir], "tr");
    expect(cities.some((c) => c.city === "any")).toBe(true);
  });
});

describe("privacy, prices, country, urgency, profile", () => {
  it("never invents prices", () => {
    expect(guardMatchedPrices([{ priceMin: 0, priceMax: 0, currency: "EUR" }])).toEqual([]);
    expect(guardMatchedPrices([{ priceMin: 1000, priceMax: 1500, currency: "EUR" }])).toHaveLength(1);
    expect(guardMatchedPrices([{ priceMin: 1000, priceMax: 1500 }], { showPriceRange: false })).toEqual([]);
  });

  it("strips clinic contact until quote acceptance", () => {
    const hidden = buildClinicFacingQuotePayload({
      leadId: "lead123",
      treatmentCategory: "dental",
      country: "DE",
      patientName: "Ada",
      patientEmail: "ada@example.com",
      patientPhone: "555",
    });
    expect(clinicFacingQuoteContainsContact(hidden)).toBe(false);
    const mail = buildClinicQuoteNotificationContent({
      lang: "en",
      leadRef: "lead123",
      treatmentLabel: "dental",
      country: "DE",
      patientName: "Ada",
      patientEmail: "ada@example.com",
    });
    expect(mail.html).not.toContain("ada@example.com");
    expect(mail.text).not.toContain("ada@example.com");
  });

  it("normalizes country names to ISO and labels by language", () => {
    expect(normalizeCountryToIso("Germany")).toBe("DE");
    expect(normalizeCountryToIso("Almanya")).toBe("DE");
    expect(normalizeCountryToIso("United Kingdom")).toBe("GB");
    expect(normalizeCountryToIso("UK")).toBe("GB");
    expect(normalizeCountryToIso("Estonya")).toBe("EE");
    expect(formatCountryLabel("DE", "tr")).toBe("Almanya");
    expect(formatCountryLabel("DE", "en")).toBe("Germany");
  });

  it("derives urgency from signals and otherwise unspecified", () => {
    expect(deriveLeadUrgency({})).toBe("unspecified");
    expect(deriveLeadUrgency({ message: "I need this urgently tomorrow" })).toBe("high");
  });

  it("hides 404 profile links and flags medical advice questions", () => {
    expect(visibleClinicProfileUrl({ profileUrl: "https://www.feelinhealthy.com/medicalcenter/x", profileLinkStatus: 404 })).toBeNull();
    expect(visibleClinicProfileUrl({ profileUrl: "https://www.feelinhealthy.com/medicalcenter/x", profileLinkBroken: true })).toBeNull();
    expect(isMedicalAdviceQuestion("Bu tedaviye uygun muyum?")).toBe(true);
  });

  it("marks known test leads and builds FH subject", () => {
    expect(isKnownTestLead({ patientEmail: "info@clinicbridge-ai.com" })).toBe(true);
    expect(isKnownTestLead({ patientName: "Alper Özgül" })).toBe(true);
    expect(isKnownTestLead({ patientName: "Test Demo" })).toBe(true);
    expect(isKnownTestLead({ sourceUrl: "https://app.clinicbridge-ai.com/demo/feelinhealthy" })).toBe(true);
    expect(
      buildAgencyLeadEmailSubject({
        leadId: "abcXYZ",
        statusLabel: "Yeni lead",
        treatment: "dental",
        country: "DE",
        locale: "tr",
      })
    ).toMatch(/^\[FH-/);
  });
});
