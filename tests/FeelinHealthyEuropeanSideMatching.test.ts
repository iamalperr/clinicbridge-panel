import { describe, expect, it } from "vitest";
import {
  clinicMatchesSide,
  clinicSidePreferenceMismatch,
  inferClinicIstanbulSide,
  sidePreferenceMismatchLabel,
} from "../lib/agency/clinicLocationMatch";
import { autoMatchClinics } from "../lib/agency/autoMatchClinics";
import { resolveAgencyClinicRecommendations } from "../lib/agency/agencyMatchingRules";
import {
  decideFeelinHealthyLocationNextStep,
  resolveIstanbulSideFromText,
} from "../lib/agency/feelinhealthyConfig";

const europeanAesthetic = {
  id: "bht-tema",
  clinicName: "BHT Clinic İstanbul TEMA Hospital",
  clinicSlug: "bht-clinic-istanbul-tema-hastanesi",
  status: "active",
  treatmentCategories: ["aesthetic_surgery"],
  location: { city: "İstanbul", district: "Halkalı" },
};

const anatolianLokman = {
  id: "lokman-istanbul",
  clinicName: "Lokman Hekim İstanbul",
  clinicSlug: "lokman-hekim-istanbul-hospital",
  status: "active",
  treatmentCategories: ["aesthetic_surgery"],
  location: { city: "İstanbul", district: "Kurtköy" },
};

const anatolianGebze = {
  id: "anadolu-medical",
  clinicName: "Anadolu Medical Center",
  clinicSlug: "anadolu-medical-center",
  status: "active",
  treatmentCategories: ["aesthetic_surgery"],
  location: { city: "Kocaeli", address: "Gebze" },
};

const europeanSecond = {
  id: "nisantasi-aesthetic",
  clinicName: "Nişantaşı Aesthetic Clinic",
  clinicSlug: "nisantasi-aesthetic",
  status: "active",
  treatmentCategories: ["aesthetic_surgery"],
  location: { city: "İstanbul", district: "Nişantaşı" },
};

describe("FeelinHealthy Istanbul side preference matching", () => {
  it("infers Anatolian side for Gebze and Kurtköy clinics", () => {
    expect(inferClinicIstanbulSide(anatolianLokman)).toBe("anatolian");
    expect(inferClinicIstanbulSide(anatolianGebze)).toBe("anatolian");
    expect(clinicMatchesSide(anatolianLokman, "istanbul", "european")).toBe(false);
    expect(clinicMatchesSide(anatolianGebze, "istanbul", "european")).toBe(false);
    expect(clinicMatchesSide(europeanAesthetic, "istanbul", "european")).toBe(true);
  });

  it("ranks European-side aesthetic clinics before Anatolian fallbacks", () => {
    const result = resolveAgencyClinicRecommendations({
      category: "aesthetic_surgery",
      city: "istanbul",
      side: "european",
      availableClinics: [
        anatolianGebze,
        anatolianLokman,
        europeanAesthetic,
        europeanSecond,
      ],
      agencyRules: [],
      agencySlug: "feelinhealthy",
      maxClinics: 3,
    });

    const ids = result.matchingCuratedClinics.map((clinic) => clinic.id);
    expect(ids).toEqual(expect.arrayContaining(["bht-tema", "nisantasi-aesthetic"]));
    expect(ids.every((id) => id === "bht-tema" || id === "nisantasi-aesthetic")).toBe(true);
    expect(ids).not.toContain("lokman-istanbul");
    expect(ids).not.toContain("anadolu-medical");
  });

  it("fills from the other side only when the preferred side has no clinic", () => {
    const preferred = autoMatchClinics({
      category: "aesthetic_surgery",
      city: "istanbul",
      side: "european",
      availableClinics: [europeanAesthetic, anatolianLokman, anatolianGebze],
      maxClinics: 3,
    });
    expect(preferred.matching.map((clinic) => clinic.id)).toEqual(["bht-tema"]);

    const fallback = autoMatchClinics({
      category: "aesthetic_surgery",
      city: "istanbul",
      side: "european",
      availableClinics: [anatolianLokman, anatolianGebze],
      maxClinics: 3,
    });
    expect(fallback.matching.map((clinic) => clinic.id)).toEqual(
      expect.arrayContaining(["lokman-istanbul", "anadolu-medical"])
    );
    expect(clinicSidePreferenceMismatch(fallback.matching[0], "istanbul", "european")).toBe(true);
    expect(sidePreferenceMismatchLabel(anatolianLokman, "tr")).toBe(
      "Anadolu Yakası – tercihinizin dışında"
    );
  });

  it("does not re-ask Istanbul side when the first message already named European side", () => {
    const detected = resolveIstanbulSideFromText(
      "I want rhinoplasty in Istanbul, European side"
    );
    expect(detected.city).toBe("istanbul");
    expect(detected.side).toBe("european");

    const next = decideFeelinHealthyLocationNextStep(
      {
        lastTreatmentCategory: "aesthetic_surgery",
        selectedCity: "istanbul",
        istanbul_side: "european",
        locationSelectionConfirmed: true,
      },
      [europeanAesthetic, anatolianLokman],
      "en"
    );
    expect(next.step).toBe("ready");
    expect(next.side).toBe("european");
  });
});
