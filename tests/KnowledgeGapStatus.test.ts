import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isKnowledgeGapReply } from "@/lib/agent/knowledgeGap";

const EN_GAP =
  "I do not have verified information on this. Our clinic team needs to confirm it so I do not mislead you. Would you like me to forward your question to the clinic team?";
const TR_GAP =
  "Bu konuda doğrulanmış bir bilgim bulunmuyor. Yanlış yönlendirmemek için klinik ekibimizden teyit edilmesi gerekir. Dilerseniz sorunuzu klinik ekibimize iletebilirim.";
const DE_GAP =
  "Diese Information ist derzeit nicht in meinen bestätigten Klinikangaben verfügbar. Um Sie nicht falsch zu informieren, fragen Sie bitte das Team.";

describe("isKnowledgeGapReply", () => {
  it.each([
    EN_GAP,
    TR_GAP,
    DE_GAP,
    "Bu bilgiyi şu anda güvenilir şekilde doğrulayamıyorum.",
    "Bu bilgi şu anda doğrulanmış klinik bilgilerim arasında bulunmuyor.",
    "I cannot reliably verify this information at the moment.",
  ])("flags %s", (reply) => {
    expect(isKnowledgeGapReply(reply)).toBe(true);
  });

  it.each([
    "İstanbul Diş Akademisi'nde ilk muayene ücretsizdir.",
    "Our clinic team is available on WhatsApp (+90 500 000 00 00).",
    "The price for composite bonding can vary based on the number of teeth.",
    "",
  ])("does not flag a real answer: %s", (reply) => {
    expect(isKnowledgeGapReply(reply)).toBe(false);
  });
});

describe("logConversation stores knowledge-gap turns as unanswered + needsTraining", () => {
  beforeEach(() => vi.resetModules());
  afterEach(() => {
    vi.doUnmock("@/lib/firebase-admin");
    vi.doUnmock("@/lib/services/conversations/conversationTranscriptService");
  });

  async function run(aiReply: string, extra: Record<string, unknown> = {}) {
    let stored: Record<string, unknown> = {};
    vi.doMock("@/lib/firebase-admin", () => ({
      getAdminDb: () => ({
        collection: () => ({
          doc: () => ({
            collection: () => ({
              doc: () => ({
                get: async () => ({ exists: false, data: () => undefined }),
                set: async (data: Record<string, unknown>) => {
                  stored = { ...stored, ...data };
                },
                create: async (data: Record<string, unknown>) => {
                  stored = { ...stored, ...data };
                },
              }),
            }),
          }),
        }),
      }),
    }));
    vi.doMock("@/lib/services/conversations/conversationTranscriptService", () => ({
      syncConversationLogMessagesFromHistory: vi.fn(async () => 4),
      commitConversationLogTurnInSingleBatch: vi.fn(async () => ({ committed: false, reason: "TOO_MANY_WRITES" })),
    }));
    const { logConversation } = await import("@/lib/agent/persistence");
    await logConversation({
      clinicId: "clinic_a",
      convId: "conv_gap",
      userMessage: "Bonding",
      aiReply,
      historyLength: 2,
      history: [],
      ...extra,
    });
    return stored;
  }

  it("English gap reply is not 'answered'", async () => {
    const stored = await run(EN_GAP);
    expect(stored.status).toBe("unanswered");
    expect(stored.needsTraining).toBe(true);
  });

  it("Turkish gap reply is not live support", async () => {
    const stored = await run(TR_GAP);
    expect(stored.status).toBe("unanswered");
    expect(stored.needsTraining).toBe(true);
  });

  it("explicit live support keeps its status but still flags training", async () => {
    const stored = await run(TR_GAP, { isLiveSupport: true });
    expect(stored.status).toBe("liveSupport");
    expect(stored.needsTraining).toBe(true);
  });

  it("normal answers stay answered", async () => {
    const stored = await run("İlk muayene ücretsizdir.");
    expect(stored.status).toBe("answered");
    expect(stored.needsTraining).toBe(false);
  });
});
