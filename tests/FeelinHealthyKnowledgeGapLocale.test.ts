import { describe, expect, it } from "vitest";
import { formatAgencyKnowledgeGapReply } from "../lib/agency/agencyKnowledgeGapReply";
import { isKnowledgeGapReply } from "../lib/agent/knowledgeGap";
import { classifyTurnFailure } from "../lib/agent/persistence";
import { isSeeClinicsFirstRequest } from "../lib/agency/feelinhealthyConfig";

describe("FeelinHealthy knowledge-gap locale and logging", () => {
  it.each([
    ["tr", "doğrulayamıyorum"],
    ["en", "cannot reliably verify"],
    ["de", "nicht zuverlässig bestätigen"],
    ["nl", "niet betrouwbaar bevestigen"],
    ["sv", "tillförlitligt bekräfta"],
  ] as const)("returns %s copy from conversationLanguage", (locale, snippet) => {
    const reply = formatAgencyKnowledgeGapReply(locale);
    expect(reply.toLowerCase()).toContain(snippet.toLowerCase());
    expect(isKnowledgeGapReply(reply)).toBe(true);
    expect(classifyTurnFailure(reply)).toBe("knowledge_gap");
  });

  it("does not treat a see-clinics-first flow question as a knowledge gap", () => {
    expect(isSeeClinicsFirstRequest("Önce klinikleri görebilir miyim?")).toBe(true);
    expect(isSeeClinicsFirstRequest("Can I see clinics first?")).toBe(true);
    expect(isKnowledgeGapReply("Önce klinikleri görebilir miyim?")).toBe(false);
    expect(classifyTurnFailure("Tabii, kriterlerinize uyan klinikleri listeliyorum.")).toBeNull();
  });
});
