import { describe, it, expect } from "vitest";
import {
  getGroupIntakePrompt,
  evaluateFeelinHealthyIntake,
  pickStaticGroup1Example,
} from "../lib/agency/feelinhealthyConfig";

const PATIENT = {
  patientName: "Can Yılmaz",
  firstName: "Alper",
  lastName: "Yılmaz",
  patientAge: 27,
  age: 27,
  patientGender: "Erkek",
  gender: "Erkek",
  patientEmail: "alper@clinicbridge-ai.com",
  patientPhone: "+905551112233",
  patientCountry: "Türkiye",
  travelDate: "Ağustos 2026",
};

describe("Intake example privacy", () => {
  it("Group 1 examples are only from the static international pool", () => {
    for (let i = 0; i < 20; i++) {
      const example = pickStaticGroup1Example("tr");
      expect(["John Smith, Erkek, 42", "Emma Johnson, Kadın, 35"]).toContain(example);
      expect(example).not.toContain("Alper");
      expect(example).not.toContain("Yılmaz");
    }
  });

  it("pre-match prompt never embeds patient name, age or gender from context", () => {
    const status = evaluateFeelinHealthyIntake({});
    const prompt = getGroupIntakePrompt(status, PATIENT, "tr");

    expect(prompt).toMatch(/seyahat/i);
    expect(prompt).not.toContain("tek bir mesajda");
    expect(prompt).not.toContain("Alper");
    expect(prompt).not.toContain("Yılmaz");
    expect(prompt).not.toContain("27");
  });

  it("quote prompt never uses patient contact fields as examples", () => {
    const status = evaluateFeelinHealthyIntake({
      lastTreatmentCategory: "implant",
      travelDate: PATIENT.travelDate,
    });
    const prompt = getGroupIntakePrompt(status, { ...PATIENT, travelDate: PATIENT.travelDate }, "tr");

    expect(prompt.toLowerCase()).toMatch(/e-posta|adınızı/);
    expect(prompt).not.toContain(PATIENT.patientEmail);
    expect(prompt).not.toContain(PATIENT.patientPhone);
    expect(prompt).not.toContain(PATIENT.patientCountry);
  });

  it("travel example is static and never uses the patient's travel date", () => {
    const status = evaluateFeelinHealthyIntake({
      lastTreatmentCategory: "implant",
    });
    expect(status.currentGroup).toBe(1);

    const prompt = getGroupIntakePrompt(status, { ...PATIENT, travelDate: undefined }, "tr");
    expect(prompt).toContain("Ekim 2026");
    expect(prompt).toMatch(/yaklaşık/i);
    expect(prompt).not.toContain("Ağustos 2026");
  });

  it("English pre-match examples stay generic", () => {
    const status = evaluateFeelinHealthyIntake({});
    const prompt = getGroupIntakePrompt(status, PATIENT, "en");
    expect(prompt.toLowerCase()).toMatch(/travel/);
    expect(prompt.toLowerCase()).not.toContain("in a single message");
    expect(prompt).not.toContain("Alper");
  });
});
