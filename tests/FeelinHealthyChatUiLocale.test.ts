import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { formatCategoryLabel } from "../lib/agency/treatmentTaxonomy";
import { getIstanbulSideClarificationCard } from "../lib/agency/feelinhealthyConfig";

const pageSource = readFileSync(resolve(__dirname, "../app/demo/feelinhealthy/page.tsx"), "utf8");

describe("FeelinHealthy chat UI follows conversation language", () => {
  it("uses conversationLanguage for chat chrome after the conversation starts", () => {
    expect(pageSource).toContain("conversationLanguage");
    expect(pageSource).toContain("demoChatCopy(chatLang");
    expect(pageSource).toContain("lang={chatLang}");
  });

  it("hides the estimated-price warning when price ranges are off", () => {
    expect(pageSource).toContain("showPrice && (m.type === \"clinic_recommendations\"");
  });

  it("translates homepage treatment categories", () => {
    expect(formatCategoryLabel("aesthetic_surgery", "en")).toBe("Aesthetic Surgery");
    expect(formatCategoryLabel("Estetik, Plastik ve Rekonstrüktif Cerrahi", "nl")).not.toMatch(/Estetik/);
    expect(formatCategoryLabel("dental", "de")).toBe("Zahnmedizin");
  });

  it("localizes Istanbul side card badges", () => {
    const nl = getIstanbulSideClarificationCard("aesthetic_surgery", "nl");
    expect(nl.options[0].badge).toBe("Centraal en toeristisch");
    expect(nl.options[2].badge).toBe("Begeleide matching");
    const en = getIstanbulSideClarificationCard("aesthetic_surgery", "en");
    expect(en.options[0].badge).toBe("Central & Tourist Hub");
  });

  it("updates the welcome copy in five languages", () => {
    expect(pageSource).toContain("homepageCategoryLabel(tr, lang)");
    expect(pageSource).not.toContain("homepageCategoryLabel(tr.slug");
    expect(pageSource).toContain("visibleClinicProfileUrl(cl)");
    expect(pageSource).toContain("kriterlerinize uyan klinikleri birlikte bulalım");
    expect(pageSource).toContain("clinics that match your criteria together");
    expect(pageSource).toContain("klinieken die bij uw criteria passen");
  });
});
