/**
 * Live-test regression: NL conversation must stay Dutch through short intake
 * answers, and a turn must not concatenate a Turkish LLM reply with a Dutch gate.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  resolveConversationLocaleWithMeta,
  isConversationSlotAnswer,
} from "../lib/conversation/conversationLanguagePolicy";
import {
  persistAgencyConversationLanguage,
  readAgencyConversationLanguage,
  resolveAgencyConversationLocale,
} from "../lib/agency/agencyConversationLocale";
import { getGroupIntakePrompt, evaluateFeelinHealthyIntake } from "../lib/agency/feelinhealthyConfig";
import { composeInterruptedAgencyReply } from "../lib/agency/conversationOrchestration";

const MATCHING_CHAT = readFileSync(
  resolve(__dirname, "../app/api/public/agency/[slug]/matching-chat/route.ts"),
  "utf8"
);

function agencyTurn(params: {
  message: string;
  persisted?: string | null;
  requestLanguage?: string;
}) {
  return resolveAgencyConversationLocale({
    currentMessage: params.message,
    persistedLocale: params.persisted,
    requestLanguage: params.requestLanguage ?? "tr",
    clinicDefaultLocale: "tr",
  });
}

describe("FeelinHealthy conversation language lock", () => {
  it("detects Dutch from the first meaningful message even when the page language is TR", () => {
    const locale = agencyTurn({
      message: "Ik wil een neuscorrectie in Istanbul, Europese kant.",
      requestLanguage: "tr",
    });
    expect(locale).toBe("nl");
  });

  it("keeps NL through Man / Test Demo / 35 and returns Dutch intake copy", () => {
    let locale = agencyTurn({
      message: "Ik wil een haartransplantatie in Istanbul.",
      requestLanguage: "tr",
    });
    expect(locale).toBe("nl");

    const replies: string[] = [];
    for (const message of ["Man", "Test Demo", "35"]) {
      expect(isConversationSlotAnswer(message)).toBe(true);
      locale = agencyTurn({ message, persisted: locale, requestLanguage: "tr" });
      expect(locale).toBe("nl");

      const ctx =
        message === "Man"
          ? { lastTreatmentCategory: "rhinoplasty" }
          : message === "Test Demo"
            ? { lastTreatmentCategory: "rhinoplasty", travelDate: "april" }
            : { lastTreatmentCategory: "rhinoplasty", travelDate: "april", patientName: "Test Demo" };
      const prompt = getGroupIntakePrompt(evaluateFeelinHealthyIntake(ctx), ctx, locale);
      replies.push(prompt);
      expect(prompt).not.toMatch(/Teşekkür|adınızı|yaşınızı|cinsiyetinizi/i);
      expect(prompt).toMatch(/Kunt u|Dank u|reis|e-mail|voornaam/i);
    }

    expect(replies).toHaveLength(3);
  });

  it("does not switch language on short slot answers", () => {
    for (const message of ["Man", "35", "OK", "Test Demo", "info@example.com", "+31 6 12345678"]) {
      const meta = resolveConversationLocaleWithMeta({
        currentMessage: message,
        persistedLocale: "nl",
        requestLanguage: "tr",
        clinicDefaultLocale: "tr",
      });
      expect(meta.locale, message).toBe("nl");
    }
  });

  it("switches only on an explicit request or a ≥3-word sentence in another language", () => {
    expect(
      agencyTurn({
        message: "Can we continue in English please?",
        persisted: "nl",
        requestLanguage: "tr",
      })
    ).toBe("en");
    expect(
      agencyTurn({
        message: "I would like a rhinoplasty consultation please",
        persisted: "nl",
        requestLanguage: "tr",
      })
    ).toBe("en");
    expect(
      agencyTurn({
        message: "Please",
        persisted: "nl",
        requestLanguage: "tr",
      })
    ).toBe("nl");
  });

  it("stores conversationLanguage as the canonical session field", () => {
    const session = persistAgencyConversationLanguage({ language: "tr" }, "nl");
    expect(session.conversationLanguage).toBe("nl");
    expect(session.language).toBe("nl");
    expect(readAgencyConversationLanguage(session)).toBe("nl");
    expect(readAgencyConversationLanguage({ language: "en" })).toBe("en");
  });

  it("does not concatenate an LLM intake answer with the deterministic gate", () => {
    expect(MATCHING_CHAT).toContain("conversationLanguage");
    expect(MATCHING_CHAT).toContain("__intakeSlotTurn");
    expect(MATCHING_CHAT).toContain("answerText: (ctx as any).__intakeSlotTurn ? null : parsed.replyText");
    const duplicated = composeInterruptedAgencyReply({
      answer: "Teşekkürler Test Demo. Şimdi yaşınızı paylaşabilir misiniz?",
      resumeCue: "Thank you, Test. Could you share your age?",
    });
    // Guard documents the old failure mode: two languages in one turn.
    expect(duplicated).toMatch(/Teşekkürler/);
    expect(duplicated).toMatch(/Thank you/);
  });
});
