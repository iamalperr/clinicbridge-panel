import { describe, expect, it } from "vitest";
import {
  clinicMatchingCategories,
  formatCategoryLabel,
  formatClinicMatchCategoryLabel,
  formatSubTreatmentLabel,
  mapTreatmentText,
  normalizeClinicTaxonomy,
  normalizeTaxonomyToken,
} from "@/lib/agency/treatmentTaxonomy";
import { hostAllowed, normalizeHost } from "@/lib/widget/normalizeHost";
import { detectTextLanguage } from "@/lib/conversation/conversationLanguagePolicy";

describe("treatment taxonomy", () => {
  it("repairs the broken Turkish dotted i", () => {
    expect(normalizeTaxonomyToken("i\u0307mplant")).toBe("implant");
    expect(mapTreatmentText("i\u0307mplant")).toMatchObject({ category: "dental", subTreatment: "implant" });
  });

  it("maps messy clinic codes and keeps facility types out of categories", () => {
    const normalized = normalizeClinicTaxonomy({
      treatmentCategories: [
        "aesthetic_plastic_reconstructive_surgery",
        "stroke_rehabilitation",
        "cardiology_cardiovascular_surgery",
        "bone_marrow_stem_cell_transplantation",
        "eye_hospital",
        "multi_specialty_hospital",
        "rehabilitation_center",
        "specialty_clinic",
        "hospital",
        "medical",
        "General",
        "rhinoplasty",
        "rhinoplasti",
        "Dental Implant",
        "Diş İmplantı",
        "implant",
        "Saç Ekimi",
        "Saç Ekimi",
      ],
    });
    expect(normalized.categories).toEqual([
      "aesthetic_surgery",
      "stroke_rehab",
      "cardiology",
      "bone_marrow",
      "dental",
      "hair_transplant",
    ]);
    expect(normalized.subTreatments).toEqual(expect.arrayContaining(["rhinoplasty", "implant"]));
    expect(normalized.facilityType).toBe("eye_hospital");
    expect(normalized.categories).not.toContain("eye_hospital");
    expect(normalized.categories).not.toContain("hospital");
  });

  it("maps free-text lead phrases", () => {
    expect(mapTreatmentText("Zahnimplantat")).toMatchObject({ category: "dental", subTreatment: "implant" });
    expect(mapTreatmentText("tandimplantaat")).toMatchObject({ category: "dental", subTreatment: "implant" });
    expect(mapTreatmentText("neus correctie")).toMatchObject({ category: "aesthetic_surgery", subTreatment: "rhinoplasty" });
    expect(mapTreatmentText("Diş Tedavisi")).toMatchObject({ category: "dental" });
  });

  it("never returns a raw code as a label", () => {
    expect(formatCategoryLabel("eye_hospital", "tr")).toBe("Diğer");
    expect(formatCategoryLabel("dental", "nl")).toBe("Tandheelkunde");
    expect(formatCategoryLabel("implant", "sv")).toBe("Tandvård");
    expect(formatSubTreatmentLabel("dental_implant", "nl")).toBe("Implantaat");
    expect(formatSubTreatmentLabel("pediatric_treatment", "en")).toBeNull();
  });

  it("matching prefers categories and falls back to treatmentCategories", () => {
    expect(clinicMatchingCategories({ categories: ["dental"], treatmentCategories: ["hospital"] })).toEqual(["dental"]);
    expect(clinicMatchingCategories({ treatmentCategories: ["implant", "eye_hospital"] })).toEqual(["dental"]);
  });

  it("labels a multi-specialty clinic with the requested category", () => {
    expect(
      formatClinicMatchCategoryLabel(
        { treatmentCategories: ["dental", "aesthetic_surgery"] },
        "aesthetic_surgery",
        "tr"
      )
    ).toBe("Estetik Cerrahi");
  });
});

describe("widget host normalization", () => {
  it("treats www and bare hosts as the same", () => {
    expect(normalizeHost("https://www.feelinhealthy.com/")).toBe("feelinhealthy.com");
    expect(normalizeHost("https://feelinhealthy.com/")).toBe("feelinhealthy.com");
    expect(hostAllowed("feelinhealthy.com", ["https://www.feelinhealthy.com/"])).toBe(true);
    expect(hostAllowed("www.feelinhealthy.com", ["feelinhealthy.com"])).toBe(true);
    expect(hostAllowed("evil.example", ["feelinhealthy.com"])).toBe(false);
  });
});

describe("Dutch and Swedish detection", () => {
  it("detects Dutch and Swedish patient messages", () => {
    expect(detectTextLanguage("Ik wil graag een afspraak voor een implantaat")).toBe("nl");
    expect(detectTextLanguage("Jag vill boka en tid för implantat")).toBe("sv");
  });
});
