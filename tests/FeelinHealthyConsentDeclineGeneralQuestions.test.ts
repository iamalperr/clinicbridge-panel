import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  consentReofferReply,
  isGeneralAgencyInformationQuestion,
  looksLikePersonalOrHealthDisclosure,
  resolveAgencyPatientContact,
} from "../lib/agency/consentDeclinePolicy";

const routeSource = readFileSync(
  resolve(__dirname, "../app/api/public/agency/[slug]/matching-chat/route.ts"),
  "utf8"
);

describe("FeelinHealthy consent decline keeps general questions answerable", () => {
  it("treats payment and bonus questions as general information", () => {
    const question = "Who do I pay, FeelinHealthy or the clinic? Is there a bonus?";
    expect(isGeneralAgencyInformationQuestion(question)).toBe(true);
    expect(looksLikePersonalOrHealthDisclosure(question)).toBe(false);
  });

  it("re-offers consent when the patient starts sharing health or matching details", () => {
    expect(looksLikePersonalOrHealthDisclosure("I need rhinoplasty in Istanbul")).toBe(true);
    expect(isGeneralAgencyInformationQuestion("I need rhinoplasty in Istanbul")).toBe(false);
    expect(consentReofferReply("en")).toMatch(/privacy consent/i);
  });

  it("uses agency patient contact fields rather than notification recipients", () => {
    expect(
      resolveAgencyPatientContact({
        contactEmail: "hello@feelinhealthy.example",
        whatsapp: "+90 555 000 00 00",
        settings: {
          notificationEmail: "ops@clinicbridge-ai.com",
          patientContactEmail: "hello@feelinhealthy.example",
          whatsapp: "+90 555 000 00 00",
        },
      })
    ).toEqual({
      contactEmail: "hello@feelinhealthy.example",
      whatsapp: "+90 555 000 00 00",
    });
  });

  it("does not hard-block declined sessions with the old general-information refusal", () => {
    expect(routeSource).not.toContain(
      "Since you declined the privacy consent, I cannot process personal or health data. I can only assist with general information."
    );
    expect(routeSource).toContain("isGeneralAgencyInformationQuestion");
  });
});
