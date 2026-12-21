import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  agencySupportedLanguages,
  resolveDemoPublicStats,
  resolvePublicAgencyContact,
} from "../lib/agency/agencyPublicContact";
import { visibleClinicProfileUrl } from "../lib/agency/profileLink";
import { isKnownTestLead } from "../lib/agency/testLead";
import { formatClinicMatchCategoryLabel } from "../lib/agency/treatmentTaxonomy";

describe("FeelinHealthy live-test data and settings fixes", () => {
  it("uses patient contact settings and ignores platform notification emails", () => {
    expect(
      resolvePublicAgencyContact({
        contactEmail: "info@clinicbridge-ai.com",
        settings: {
          patientContactEmail: "hello@agency.example",
          whatsapp: "+90 555 111 22 33",
          notificationEmail: "ops@clinicbridge-ai.com",
        },
      })
    ).toEqual({
      contactEmail: "hello@agency.example",
      whatsapp: "+90 555 111 22 33",
    });

    expect(
      resolvePublicAgencyContact({
        contactEmail: "info@clinicbridge-ai.com",
        settings: { notificationEmail: "ops@clinicbridge-ai.com" },
      })
    ).toEqual({ contactEmail: null, whatsapp: null });
  });

  it("reads widget languages from the agency supportedLanguages list", () => {
    expect(agencySupportedLanguages({ supportedLanguages: ["en", "de", "nl", "sv", "tr"] })).toEqual([
      "en",
      "de",
      "nl",
      "sv",
      "tr",
    ]);
    const configSource = readFileSync(
      resolve(__dirname, "../app/api/public/agency/[slug]/config/route.ts"),
      "utf8"
    );
    expect(configSource).toContain("agencySupportedLanguages(agencyData)");
    expect(configSource).not.toContain("widget.supportedLanguages");
  });

  it("skips facilityType codes on cards and labels multi-specialty hospitals", () => {
    expect(
      formatClinicMatchCategoryLabel(
        { treatmentCategories: ["eye_hospital", "dental"] },
        null,
        "tr"
      )
    ).toBe("Diş Tedavisi");
    expect(
      formatClinicMatchCategoryLabel(
        {
          clinicName: "Memorial Hospital",
          treatmentCategories: [
            "dental",
            "hair_transplant",
            "aesthetic_surgery",
            "oncology",
            "ivf",
            "cardiology",
            "check_up",
            "eye_treatments",
            "bone_marrow",
            "stroke_rehab",
          ],
        },
        null,
        "tr"
      )
    ).toBe("Hastane · 10 branş");
    expect(
      formatClinicMatchCategoryLabel(
        {
          facilityType: "hospital",
          treatmentCategories: [
            "hospital",
            "dental",
            "aesthetic_surgery",
            "ivf",
            "oncology",
            "cardiology",
            "eye_treatments",
            "hair_transplant",
            "check_up",
            "bone_marrow",
          ],
        },
        null,
        "tr"
      )
    ).toBe("Hastane · 9 branş");
  });

  it("hides broken profile links and marks demo or Test Demo leads as test", () => {
    expect(
      visibleClinicProfileUrl({
        profileUrl: "https://www.feelinhealthy.com/medicalcenter/intermed-health-group-nisantasi",
        profileLinkBroken: true,
      })
    ).toBeNull();
    expect(isKnownTestLead({ patientName: "Test Demo" })).toBe(true);
    expect(isKnownTestLead({ patientEmail: "info@clinicbridge-ai.com" })).toBe(true);
    expect(isKnownTestLead({ sourceUrl: "http://localhost:3000/demo/feelinhealthy" })).toBe(true);
    expect(isKnownTestLead({ patientName: "Ayşe Yılmaz", sourceUrl: "https://feelinhealthy.com" })).toBe(
      false
    );
  });

  it("hides unsourced demo stats when agency settings are empty", () => {
    expect(resolveDemoPublicStats({ settings: {} })).toEqual({
      satisfaction: null,
      countries: null,
      savings: null,
    });
    expect(
      resolveDemoPublicStats({
        settings: { demoSatisfaction: "98%", demoCountries: "40+", demoSavings: "70%" },
      })
    ).toEqual({
      satisfaction: "98%",
      countries: "40+",
      savings: "70%",
    });
    const demoSource = readFileSync(resolve(__dirname, "../app/demo/feelinhealthy/page.tsx"), "utf8");
    expect(demoSource).not.toContain('{ val: "98%"');
    expect(demoSource).not.toContain('{ val: "40+"');
    expect(demoSource).not.toContain('{ val: "70%"');
  });
});
