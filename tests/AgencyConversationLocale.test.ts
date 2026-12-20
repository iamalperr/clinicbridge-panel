import { describe, expect, it } from "vitest";
import {
  agencyTurnLocale,
  resolveAgencyConversationLocale,
} from "../lib/agency/agencyConversationLocale";
import { getGroupIntakePrompt, evaluateFeelinHealthyIntake } from "../lib/agency/feelinhealthyConfig";
import { composeExplainBeforeAskIntakePrompt } from "../lib/agency/intakeExplainBeforeAsk";

describe("Agency conversation locale", () => {
  it("keeps Dutch and Swedish request language", () => {
    expect(
      resolveAgencyConversationLocale({
        requestLanguage: "nl",
        currentMessage: "Ik wil een haartransplantatie in Istanbul",
        clinicDefaultLocale: "tr",
      })
    ).toBe("nl");
    expect(
      resolveAgencyConversationLocale({
        requestLanguage: "sv",
        currentMessage: "Jag vill ha en hårtransplantation i Istanbul",
        clinicDefaultLocale: "tr",
      })
    ).toBe("sv");
  });

  it("does not treat Dutch as Turkish for intake copy", () => {
    const prompt = getGroupIntakePrompt(evaluateFeelinHealthyIntake({}), {}, "nl");
    expect(prompt.toLowerCase()).toContain("voornaam");
    expect(prompt).not.toContain("Adınızı");
  });

  it("asks for a missing Dutch name in Dutch", () => {
    const ctx = { patientGender: "female", patientAge: 34 };
    const prompt = getGroupIntakePrompt(evaluateFeelinHealthyIntake(ctx), ctx, "nl");
    expect(prompt.toLowerCase()).toContain("voornaam");
    expect(prompt).not.toContain("Could you share");
  });

  it("asks Group 1 in Swedish after consent", () => {
    const composed = composeExplainBeforeAskIntakePrompt({
      context: { lastTreatmentCategory: "hair_transplant", quoteConsent: true },
      locale: "sv",
    });
    expect(composed.prompt).toContain("förnamn");
    expect(composed.prompt).not.toContain("Adınızı");
    expect(composed.prompt).not.toContain("kimlik ve temel profil");
  });

  it("falls back unknown locales to Turkish", () => {
    expect(agencyTurnLocale("xx")).toBe("tr");
  });
});
