import { describe, expect, it } from "vitest";
import {
  preferredClinicProfileCheckUrl,
  repairedClinicProfileUrl,
  slugifyClinicName,
} from "../lib/agency/profileLink";

describe("clinic profile slug transliteration", () => {
  it("converts Turkish letters instead of deleting them", () => {
    expect(slugifyClinicName("Beyazışık İzmir Dental Group")).toBe("beyazisik-izmir-dental-group");
    expect(slugifyClinicName("Dünyagöz Ataköy")).toBe("dunyagoz-atakoy");
    expect(slugifyClinicName("Özel İlke Ağız ve Diş Sağlığı Polikliniği")).toBe(
      "ozel-ilke-agiz-ve-dis-sagligi-poliklinigi"
    );
    expect(slugifyClinicName("İstanbul Diş Akademisi")).toBe("istanbul-dis-akademisi");
    expect(slugifyClinicName("Hospitadent Dental Group Çamlıca")).toBe(
      "hospitadent-dental-group-camlica"
    );
  });

  it("checks externalSourceUrl before canonicalSourceUrl and profileUrl", () => {
    expect(
      preferredClinicProfileCheckUrl({
        externalSourceUrl: "https://feelinhealthy.com/medicalcenter/beyazisik-izmir-dental-group",
        canonicalSourceUrl: "https://feelinhealthy.com/medicalcenter/other",
        profileUrl: "https://www.feelinhealthy.com/medicalcenter/beyazk-izmir-dental-group",
      })
    ).toBe("https://feelinhealthy.com/medicalcenter/beyazisik-izmir-dental-group");

    expect(
      preferredClinicProfileCheckUrl({
        canonicalSourceUrl: "https://feelinhealthy.com/medicalcenter/dunyagoz-atakoy",
        profileUrl: "https://www.feelinhealthy.com/medicalcenter/dnyagz-ataky",
      })
    ).toBe("https://feelinhealthy.com/medicalcenter/dunyagoz-atakoy");

    expect(
      preferredClinicProfileCheckUrl({
        profileUrl: "https://www.feelinhealthy.com/medicalcenter/westdent-clinic",
      })
    ).toBe("https://www.feelinhealthy.com/medicalcenter/westdent-clinic");
  });

  it("repairs a stripped profileUrl from the FeelinHealthy source URL", () => {
    expect(
      repairedClinicProfileUrl({
        clinicName: "Beyazışık İzmir Dental Group",
        profileUrl: "https://www.feelinhealthy.com/medicalcenter/beyazk-izmir-dental-group",
        externalSourceUrl: "https://feelinhealthy.com/medicalcenter/beyazisik-izmir-dental-group",
      })
    ).toBe("https://feelinhealthy.com/medicalcenter/beyazisik-izmir-dental-group");

    expect(
      repairedClinicProfileUrl({
        profileUrl: "https://www.feelinhealthy.com/medicalcenter/westdent-clinic",
        externalSourceUrl: "https://feelinhealthy.com/medicalcenter/westdent-clinic",
      })
    ).toBeNull();
  });
});
