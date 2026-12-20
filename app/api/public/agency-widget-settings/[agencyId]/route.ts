import { NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

export async function GET(
  req: Request,
  { params }: { params: Promise<{ agencyId: string }> }
) {
  try {
    const { agencyId } = await params;
    if (!agencyId) {
      return NextResponse.json({ error: "agencyId required" }, { status: 400, headers: CORS });
    }

    const adminDb = getAdminDb();
    if (!adminDb) {
      return NextResponse.json({ error: "db unavailable" }, { status: 503, headers: CORS });
    }

    let agencyDoc = await adminDb.collection("agencies").doc(agencyId).get();
    if (!agencyDoc.exists) {
      const bySlug = await adminDb.collection("agencies").where("slug", "==", agencyId).limit(1).get();
      if (bySlug.empty) {
        return NextResponse.json({ error: "Agency not found" }, { status: 404, headers: CORS });
      }
      agencyDoc = bySlug.docs[0];
    }

    const raw = agencyDoc.data()!;
    const resolvedAgencyId = agencyDoc.id;
    const { hostAllowed } = await import("@/lib/widget/normalizeHost");
    const origin = req.headers.get("origin") || req.headers.get("referer") || "";
    const allowed = [...(Array.isArray(raw.allowedDomains) ? raw.allowedDomains : []), raw.domain].filter(Boolean);
    if (origin && allowed.length > 0 && !hostAllowed(origin, allowed)) {
      return NextResponse.json({ error: "Domain not allowed" }, { status: 403, headers: CORS });
    }

    const publicSettings = {
      agencyId: resolvedAgencyId,
      name: raw.name || "Agency",
      branding: {
        primaryColor: raw.branding?.primaryColor || "#10b981",
        accentColor: raw.branding?.accentColor || undefined,
      },
      supportedLanguages: raw.supportedLanguages || ["en"],
      privacy: {
        enabled: true,
        privacyUrl: raw.privacyUrl || raw.privacySettings?.noticeUrlTr || (raw.slug === "feelinhealthy" ? "https://www.feelinhealthy.com/kvkk" : "https://app.clinicbridge-ai.com/kvkk"),
        requireConsent: true,
      },
      treatmentCategories: raw.treatmentCategories || [],
      partnerRefParams: raw.settings?.partnerRefParams || ["ref", "partner", "utm_source"],
      widget: {
        title: raw.name || "Health Tourism Assistant",
        assistantName: raw.name || "Health Assistant",
        primaryColor: raw.branding?.primaryColor || "#10b981",
        defaultLanguage: "auto",
        messages: {
          tr: {
            greetingMessage: "Merhaba! Tedavi ihtiyacınızı yazın. Kriterlerinize uyan klinikleri listeleyebiliriz; karşılaştırıp teklif isteyebilirsiniz.",
            inputPlaceholder: "Tedavi ihtiyacınızı yazın...",
            quickActions: [
              "Tedavim için doğru kliniği bul",
              "Tedavi seçeneklerini karşılaştır",
              "Tedavi talebimi başlat",
            ],
          },
          en: {
            greetingMessage: "Hello! Describe your treatment need. We can list clinics that match your criteria so you can compare them and request quotes.",
            inputPlaceholder: "Describe your treatment needs...",
            quickActions: [
              "Find the right clinic for my treatment",
              "Compare treatment options",
              "Start my treatment request",
            ],
          },
        },
      },
    };

    return NextResponse.json(publicSettings, { headers: CORS });
  } catch (err) {
    console.error("[agency-widget-settings] Error:", err);
    return NextResponse.json({ error: "Internal error" }, { status: 500, headers: CORS });
  }
}
