import { describe, it, expect } from "vitest";
import {
  evaluateFeelinHealthyIntake,
  getGroupIntakePrompt,
  isReadyForClinicMatching,
  isSeeClinicsFirstRequest,
  treatmentRequiresAgeAndGender,
} from "../lib/agency/feelinhealthyConfig";
import { resolveNextConversationAction } from "../lib/agency/feelinhealthyConversationMachine";
import { SlotExtractor } from "../lib/conversation/slotExtractor";

const clinics = [
  {
    id: "est-1",
    clinicName: "European Aesthetic",
    treatmentCategories: ["plastic_surgery"],
    location: { city: "İstanbul", address: "Şişli" },
  },
];

describe("FeelinHealthy live-test intake order", () => {
  it("does not ask gender first and does not require phone to match", () => {
    const ctx = {
      quoteConsent: true,
      lastTreatmentCategory: "rhinoplasty",
      travelDate: "April 2026",
      selectedCity: "istanbul",
      istanbul_side: "european",
      locationSelectionConfirmed: true,
      sideSelectionConfirmed: true,
    };
    expect(evaluateFeelinHealthyIntake(ctx).group1Complete).toBe(true);
    expect(isReadyForClinicMatching(ctx).ready).toBe(true);
    expect(isReadyForClinicMatching(ctx).missing).not.toContain("intake_group2");
    const next = resolveNextConversationAction(ctx, {
      availableClinics: clinics,
      locale: "en",
      promptContext: ctx,
    });
    expect(next.kind).toBe("match_clinics");
  });

  it("asks travel period before clinics, not name or gender, for rhinoplasty", () => {
    const ctx = {
      quoteConsent: true,
      lastTreatmentCategory: "rhinoplasty",
    };
    const next = resolveNextConversationAction(ctx, { locale: "nl", promptContext: ctx });
    expect(next.kind).toBe("intake");
    if (next.kind === "intake") {
      expect(next.group).toBe(1);
      expect(next.prompt.toLowerCase()).not.toMatch(/geslacht|voornaam|gender|first name/);
      expect(next.prompt.toLowerCase()).toMatch(/reis|travel|dönem|period/);
    }
  });

  it("requires age and gender only for IVF", () => {
    expect(treatmentRequiresAgeAndGender({ lastTreatmentCategory: "rhinoplasty" })).toBe(false);
    expect(treatmentRequiresAgeAndGender({ lastTreatmentCategory: "ivf" })).toBe(true);
    const ivf = evaluateFeelinHealthyIntake({
      lastTreatmentCategory: "ivf",
      travelDate: "April 2026",
    });
    expect(ivf.group1Complete).toBe(false);
    expect(ivf.missingFieldsInCurrentGroup).toEqual(["patientGender", "patientAge"]);
  });

  it("goes to matching when the patient asks to see clinics first", () => {
    expect(isSeeClinicsFirstRequest("Can I see clinics first?")).toBe(true);
    const ctx = {
      quoteConsent: true,
      lastTreatmentCategory: "rhinoplasty",
      selectedCity: "istanbul",
      istanbul_side: "european",
      locationSelectionConfirmed: true,
      sideSelectionConfirmed: true,
      lastUserMessage: "Can I see clinics first?",
    };
    const next = resolveNextConversationAction(ctx, {
      availableClinics: clinics,
      locale: "en",
      promptContext: ctx,
    });
    expect(next.kind).toBe("match_clinics");
  });

  it("parses multi-field answers and first-message facts without re-asking", () => {
    const first = SlotExtractor.extractSlots(
      "I need 4 implants in Istanbul, European side, from the UK, in April",
      {},
      "en"
    ).extracted;
    expect(first.patientCountry).toMatch(/İngiltere|United Kingdom|UK/i);
    expect(String(first.travelDate || first.travelDateText || "")).toMatch(/april/i);

    const combined = SlotExtractor.extractSlots(
      "Male, my name is Test Demo",
      {},
      "en",
      "Europe/Istanbul",
      "patientName"
    ).extracted;
    expect(combined.patientName).toBe("Test Demo");
    expect(combined.patientGender).toMatch(/male|erkek/i);

    const contact = SlotExtractor.extractSlots(
      "35. Email test.demo@example.com, phone +90 555 111 22 33",
      {},
      "en"
    ).extracted;
    expect(contact.patientAge).toBe(35);
    expect(contact.email).toBe("test.demo@example.com");
    expect(contact.phone).toBeTruthy();

    const quotePrompt = getGroupIntakePrompt(
      evaluateFeelinHealthyIntake({ travelDate: "April", patientName: "Test Demo" }),
      { travelDate: "April", patientName: "Test Demo" },
      "en"
    );
    expect(quotePrompt.toLowerCase()).toContain("email");
    expect(quotePrompt.toLowerCase()).not.toContain("surname");
  });
});
