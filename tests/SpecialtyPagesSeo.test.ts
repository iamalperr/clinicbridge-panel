import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isMarketingDocumentPath, isPublicRoute } from "../lib/auth/publicRoutes";
import { publicSitemapUrls } from "../lib/seo/publicSitemap";
import { SPECIALTY_PAGES, specialtyFaqJsonLd } from "../lib/seo/specialtyPages";

describe("specialty SEO pages", () => {
  it.each(SPECIALTY_PAGES.map((page) => [page.path, page] as const))(
    "%s is public, a marketing document, in the sitemap and allowed on the landing host",
    (path, page) => {
      expect(isPublicRoute(path)).toBe(true);
      expect(isMarketingDocumentPath(path)).toBe(true);
      expect(publicSitemapUrls()).toContain(`https://clinicbridge-ai.com${path}`);
      expect(readFileSync("middleware.ts", "utf8")).toContain(`"${path}"`);
      expect(readFileSync(`app${path}/page.tsx`, "utf8")).toContain("SpecialtyAssistantPage");
      expect(page.title.length).toBeLessThanOrEqual(60);
      expect(page.description.length).toBeLessThanOrEqual(200);
      expect(specialtyFaqJsonLd(page).mainEntity.length).toBe(page.faq.length);
    }
  );

  it("is linked from the clinic assistant page", () => {
    const hub = readFileSync("app/klinikler-icin-yapay-zeka-asistani/page.tsx", "utf8");
    for (const page of SPECIALTY_PAGES) expect(hub).toContain(`href="${page.path}"`);
  });
});

describe("indexing signals", () => {
  it("sets html lang from the path instead of a hard-coded en", () => {
    const layout = readFileSync("app/layout.tsx", "utf8");
    expect(layout).toContain("lang={htmlLang}");
    expect(layout).not.toContain('<html lang="en"');
  });

  it("marks the app subdomain noindex", () => {
    const middleware = readFileSync("middleware.ts", "utf8");
    expect(middleware).toContain('"X-Robots-Tag", "noindex, nofollow"');
  });
});
