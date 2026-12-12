import type { Metadata } from "next";
import Link from "next/link";
import LandingChrome from "@/components/landing/LandingChrome";
import DemoCTASection from "@/components/landing/DemoCTASection";
import JsonLd from "@/components/landing/JsonLd";
import { breadcrumbJsonLd } from "@/lib/seo/jsonLd";
import { PUBLIC_SITE_ORIGIN } from "@/lib/seo/publicSitemap";
import { SPECIALTY_PAGES, specialtyFaqJsonLd, type SpecialtyPageContent } from "@/lib/seo/specialtyPages";

export function specialtyMetadata(page: SpecialtyPageContent): Metadata {
  return {
    title: { absolute: page.title },
    description: page.description,
    alternates: { canonical: `${PUBLIC_SITE_ORIGIN}${page.path}` },
  };
}

export default function SpecialtyAssistantPage({ page }: { page: SpecialtyPageContent }) {
  const related = SPECIALTY_PAGES.filter((other) => other.path !== page.path);

  return (
    <LandingChrome>
      <JsonLd
        data={[
          specialtyFaqJsonLd(page),
          breadcrumbJsonLd([
            { name: "Ana sayfa", path: "/" },
            { name: "Klinikler için yapay zekâ asistanı", path: "/klinikler-icin-yapay-zeka-asistani" },
            { name: page.breadcrumb, path: page.path },
          ]),
        ]}
      />

      <section className="lp-hero">
        <div className="lp-container">
          <h1>{page.h1}</h1>
          <p className="lp-hero-subtitle">{page.definition}</p>
          <div className="lp-hero-ctas">
            <a className="lp-btn lp-btn-primary" href="#contact">
              Kliniğiniz için demo isteyin
            </a>
            <Link className="lp-btn lp-btn-secondary" href="/kurulum-rehberi">
              Kurulum rehberi
            </Link>
          </div>
        </div>
      </section>

      <section className="lp-section">
        <div className="lp-container">
          <h2 className="lp-section-title">{page.questionsTitle}</h2>
          <p className="lp-section-subtitle">{page.questionsIntro}</p>
          <div className="lp-cards-grid lp-cards-grid-3">
            {page.questions.map((question) => (
              <article className="lp-card" key={question}>
                <p>“{question}”</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="lp-section lp-section-alt">
        <div className="lp-container">
          <h2 className="lp-section-title">Örnek hasta akışları</h2>
          <div className="lp-cards-grid lp-cards-grid-3">
            {page.scenarios.map((scenario) => (
              <article className="lp-card" key={scenario.title}>
                <p className="lp-product-label">{scenario.label}</p>
                <h3>{scenario.title}</h3>
                {scenario.intro ? <p>{scenario.intro}</p> : null}
                {scenario.lines.map((line, index) => (
                  <p key={index} dir="auto">
                    <strong>{line.speaker}:</strong> {line.text}
                  </p>
                ))}
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="lp-section">
        <div className="lp-container">
          <h2 className="lp-section-title">Neden ClinicBridge AI?</h2>
          <div className="lp-cards-grid lp-cards-grid-3">
            {page.benefits.map((benefit) => (
              <article className="lp-card" key={benefit.title}>
                <h3>{benefit.title}</h3>
                <p>{benefit.text}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="lp-section lp-section-alt">
        <div className="lp-container lp-faq">
          <h2 className="lp-section-title">Sık sorulan sorular</h2>
          <div className="lp-faq-list">
            {page.faq.map((item) => (
              <article key={item.question}>
                <h3>{item.question}</h3>
                <p>{item.answer}</p>
              </article>
            ))}
          </div>
          <p style={{ marginTop: "2rem", textAlign: "center" }}>
            Diğer sayfalar:{" "}
            <Link href="/klinikler-icin-yapay-zeka-asistani">Klinikler için yapay zekâ asistanı</Link>
            {related.map((other) => (
              <span key={other.path}>
                {" · "}
                <Link href={other.path}>{other.breadcrumb}</Link>
              </span>
            ))}
            {" · "}
            <Link href="/fiyatlandirma">Fiyatlandırma</Link>
          </p>
        </div>
      </section>

      <DemoCTASection />
    </LandingChrome>
  );
}
