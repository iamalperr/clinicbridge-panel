import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { SlotExtractor, looksLikeRequestPhrase } from "../lib/conversation/slotExtractor";
import {
  evaluateFeelinHealthyIntake,
  getGroupIntakePrompt,
} from "../lib/agency/feelinhealthyConfig";

const REPO_ROOT = resolve(__dirname, "..");
const MATCHING_CHAT_ROUTE = "app/api/public/agency/[slug]/matching-chat/route.ts";
const routeSource = readFileSync(resolve(REPO_ROOT, MATCHING_CHAT_ROUTE), "utf8");

/** Extraction as the demo performs it outside Group 1 (no name expected). */
const extract = (message: string) =>
  SlotExtractor.extractSlots(message, {}, "tr").extracted;

/** Extraction while Group 1 is open, where a bare name is a valid answer. */
const extractDuringGroup1 = (message: string) =>
  SlotExtractor.extractSlots(message, {}, "tr", "Europe/Istanbul", "patientName").extracted;

const TREATMENT_REQUESTS = [
  "İstanbul'da implant yaptırmak istiyorum.",
  "İstanbul'da implant yaptırmak istiyorum",
  "implant yaptırmak istiyorum",
  "Saç ekimi yaptırmak istiyorum",
  "Diş tedavisi olmak istiyorum",
  "Burun estetiği olmak istiyorum",
  "Zirkonyum kaplama yaptırmak istiyorum",
];

describe("FeelinHealthy Group 1 intake regression", () => {
  describe("A treatment request is never patient information", () => {
    it.each(TREATMENT_REQUESTS)("extracts no name from %j", (message) => {
      const outside = extract(message);
      expect(outside.patientName).toBeUndefined();
      expect(outside.firstName).toBeUndefined();
      expect(outside.lastName).toBeUndefined();

      // Even while Group 1 is open the request must not become a name.
      const during = extractDuringGroup1(message);
      expect(during.patientName).toBeUndefined();
      expect(during.firstName).toBeUndefined();
    });

    it("keeps the pending request usable for treatment matching", () => {
      const extracted = extract("İstanbul'da implant yaptırmak istiyorum.");
      expect(extracted.treatment).toBe("implant");
      expect(extracted.patientName).toBeUndefined();
    });

    it("classifies request phrasing so a model-supplied name can be rejected", () => {
      expect(looksLikeRequestPhrase("implant yaptırmak istiyorum")).toBe(true);
      expect(looksLikeRequestPhrase("Diş tedavisi olmak istiyorum")).toBe(true);
      expect(looksLikeRequestPhrase("randevu almak istiyorum")).toBe(true);
      expect(looksLikeRequestPhrase("Can Yılmaz")).toBe(false);
      expect(looksLikeRequestPhrase("Kemal Sunal")).toBe(false);
    });

    it("never fills an intake field from the replayed request in the route", () => {
      expect(routeSource).toContain("isReplayedTreatmentRequest = true");
      expect(routeSource).toContain("if (!isReplayedTreatmentRequest && !structuredLocationAction) {");
      expect(routeSource).toContain("!looksLikeRequestPhrase(parsed.patientName)");
    });

    it("still resolves treatment and location from the replayed request", () => {
      const guardStart = routeSource.indexOf(
        "if (!isReplayedTreatmentRequest && !structuredLocationAction) {"
      );
      const treatmentAssign = routeSource.indexOf(
        'updateAgencyFieldWithProvenanceNow(\n          ctx,\n          "lastTreatmentCategory"'
      );
      const treatmentAssignAlt = routeSource.indexOf('"lastTreatmentCategory"');
      const idx =
        treatmentAssign > -1
          ? treatmentAssign
          : routeSource.indexOf("lastTreatmentCategory");
      expect(idx).toBeGreaterThan(-1);
      expect(idx).toBeLessThan(guardStart);
      expect(treatmentAssignAlt).toBeGreaterThan(-1);
      expect(routeSource).toContain("updateAgencyFieldWithProvenanceNow");
    });
  });

  describe("Pre-match intake asks travel details, not identity", () => {
    it("asks for the travel period when nothing is known", () => {
      const status = evaluateFeelinHealthyIntake({ lastTreatmentCategory: "implant" });
      const promptTr = getGroupIntakePrompt(status, {}, "tr");

      expect(status.missingFieldsInCurrentGroup).toEqual(["travelDate"]);
      expect(promptTr).toMatch(/seyahat/i);
      expect(promptTr).not.toContain("cinsiyetinizi");
    });

    it("does not ask age or gender for implant treatment", () => {
      const ctx = { lastTreatmentCategory: "implant", patientName: "Can Yılmaz" };
      const status = evaluateFeelinHealthyIntake(ctx);
      const promptTr = getGroupIntakePrompt(status, ctx, "tr");

      expect(status.currentGroup).toBe(1);
      expect(promptTr).toMatch(/seyahat/i);
      expect(promptTr).not.toContain("yaşınızı");
      expect(promptTr).not.toContain("tek bir mesajda");
    });

    it("asks for the travel period in English too", () => {
      const promptEn = getGroupIntakePrompt(evaluateFeelinHealthyIntake({}), {}, "en");
      expect(promptEn.toLowerCase()).toContain("travel");
      expect(promptEn.toLowerCase()).not.toContain("gender");
    });

    it("never asks for a budget", () => {
      const promptTr = getGroupIntakePrompt(evaluateFeelinHealthyIntake({}), {}, "tr");
      expect(promptTr.toLowerCase()).not.toContain("bütçe");
      expect(promptTr.toLowerCase()).not.toContain("budget");
    });

    it("treats a lone first name as incomplete quote contact", () => {
      const status = evaluateFeelinHealthyIntake({
        lastTreatmentCategory: "implant",
        travelDate: "Ekim 2026",
        patientName: "Alper",
      });
      expect(status.group2Complete).toBe(false);
      expect(status.missingFieldsInCurrentGroup).toContain("patientName");
    });

    it("accepts a first name and surname supplied separately for quote contact", () => {
      const status = evaluateFeelinHealthyIntake({
        lastTreatmentCategory: "implant",
        travelDate: "Ekim 2026",
        firstName: "Alper",
        lastName: "Yılmaz",
        patientEmail: "alper@example.com",
      });
      expect(status.group1Complete).toBe(true);
      expect(status.group2Complete).toBe(true);
    });

    it("does not treat a treatment request stored as a name as a complete name", () => {
      const status = evaluateFeelinHealthyIntake({
        lastTreatmentCategory: "implant",
        travelDate: "Ekim 2026",
        patientName: "implant yaptırmak istiyorum",
      });
      expect(status.group2Complete).toBe(false);
    });
  });

  describe("A genuine Group 1 answer is understood", () => {
    it.each([
      ["Can Yılmaz, Erkek, 27", "Can Yılmaz", 27, "male"],
      ["Can Yılmaz - 27 - Erkek", "Can Yılmaz", 27, "male"],
      ["Ayşe Yılmaz, Kadın, 34", "Ayşe Yılmaz", 34, "female"],
    ])("parses %j in a single message", (message, name, age, gender) => {
      const extracted = extract(message as string);
      expect(extracted.patientName).toBe(name);
      expect(extracted.patientAge).toBe(age);
      expect(extracted.patientGender).toBe(gender);
    });

    it("parses a combined identity message without requiring it before clinics", () => {
      const extracted = extract("Can Yılmaz, Erkek, 27");
      expect(extracted.patientName).toBe("Can Yılmaz");
      expect(extracted.patientAge).toBe(27);
    });

    it("accepts an explicitly introduced name", () => {
      expect(extract("Adım Can Yılmaz").patientName).toBe("Can Yılmaz");
    });

    it("accepts a Dutch name with a surname particle", () => {
      const extracted = SlotExtractor.extractSlots(
        "Mijn naam is Anna de Vries, vrouw, 34",
        {},
        "nl",
        "Europe/Istanbul",
        "patientName"
      ).extracted;
      expect(extracted.patientName).toBe("Anna de Vries");
      expect(extracted.patientAge).toBe(34);
      expect(extracted.patientGender).toBe("female");
    });

    it("accepts a bare name while Group 1 is open", () => {
      expect(extractDuringGroup1("Can Yılmaz").patientName).toBe("Can Yılmaz");
    });

    it("asks the extractor for travel date before quote contact", () => {
      expect(routeSource).toContain("let expectedIntakeSlot");
      expect(routeSource).toContain('expectedIntakeSlot = intakeNow.missingFieldsInCurrentGroup.includes("travelDate")');
      expect(routeSource).toContain("shouldAllowLlmAssistForIntakeGate");
    });
  });

  describe("Untouched behaviour", () => {
    it("leaves the KVKK consent gate in place", () => {
      expect(routeSource).toContain("privacy_consent_response");
      expect(routeSource).toContain("ctx.pendingUserMessage = finalMessage || message");
      expect(routeSource).toContain("sessionContext.quoteConsent = true");
    });

    it("leaves the Istanbul side clarification in place", () => {
      expect(routeSource).toContain("side_selection");
      expect(routeSource).toContain("istanbul_side");
    });

    it("keeps quote contact as name plus email, with phone optional", () => {
      const group2 = evaluateFeelinHealthyIntake({
        lastTreatmentCategory: "implant",
        travelDate: "Ekim 2026",
      });
      expect(group2.currentGroup).toBe(2);
      expect(group2.missingFieldsInCurrentGroup).toEqual(["patientName", "patientEmail"]);

      const complete = evaluateFeelinHealthyIntake({
        lastTreatmentCategory: "implant",
        travelDate: "Ekim 2026",
        patientName: "Can Yılmaz",
        patientEmail: "a@b.com",
      });
      expect(complete.currentGroup).toBe("completed");
      expect(complete.group3Complete).toBe(true);
    });
  });
});
