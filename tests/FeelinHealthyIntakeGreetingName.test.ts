import { describe, it, expect } from "vitest";
import {
  evaluateFeelinHealthyIntake,
  getGroupIntakePrompt,
  usablePatientFirstName,
} from "../lib/agency/feelinhealthyConfig";
import { SlotExtractor } from "../lib/conversation/slotExtractor";
import { isPlausiblePatientFullName, parseFullNameSlot, toSlotInput } from "../lib/conversation/slotParsing";

describe("FeelinHealthy intake greeting name", () => {
  it("does not treat prepositions or months as a patient name", () => {
    expect(isPlausiblePatientFullName("in")).toBe(false);
    expect(isPlausiblePatientFullName("in April")).toBe(false);
    expect(parseFullNameSlot(toSlotInput("in April"), { allowBare: true }).status).not.toBe("filled");
    expect(parseFullNameSlot(toSlotInput("I am in London"), { allowBare: true }).status).not.toBe("filled");
    expect(
      SlotExtractor.extractSlots("in April", {}, "nl", "Europe/Istanbul", "patientName").extracted.patientName
    ).toBeUndefined();
  });

  it("uses an unaddressed thank-you when no real name is stored", () => {
    const ctx = { travelDate: "April 2026", patientName: "in" };
    expect(usablePatientFirstName(ctx)).toBe("");
    const nl = getGroupIntakePrompt(evaluateFeelinHealthyIntake(ctx), ctx, "nl");
    const tr = getGroupIntakePrompt(evaluateFeelinHealthyIntake(ctx), ctx, "tr");
    expect(nl).toMatch(/^Dank u\./);
    expect(nl).not.toMatch(/Dank u, in/i);
    expect(tr).toMatch(/^Teşekkür ederim\./);
    expect(tr).not.toMatch(/Teşekkür ederim in/i);
  });

  it("addresses the patient after a real full name is stored", () => {
    const ctx = { travelDate: "April 2026", patientName: "Test Demo" };
    expect(usablePatientFirstName(ctx)).toBe("Test");
    const nl = getGroupIntakePrompt(evaluateFeelinHealthyIntake(ctx), ctx, "nl");
    const tr = getGroupIntakePrompt(evaluateFeelinHealthyIntake(ctx), ctx, "tr");
    expect(nl).toMatch(/^Dank u, Test\./);
    expect(tr).toMatch(/^Teşekkür ederim Test\./);
  });
});
