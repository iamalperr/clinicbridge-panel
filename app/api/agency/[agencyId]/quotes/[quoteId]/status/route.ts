import { NextResponse } from "next/server";
import { AuthError, requireAgencyAccess } from "@/lib/services/apiAuth";
import { getAdminDb } from "@/lib/firebase-admin";
import { notifyClinicsOfQuoteRequest, scheduleAndProcessAgencyLeadNotification } from "@/lib/services/agencyNotificationService";
import type { QuoteStatus } from "@/lib/types/matching";

export const dynamic = "force-dynamic";

const ALLOWED: QuoteStatus[] = [
  "draft",
  "waiting_consent",
  "requested",
  "clinic_reviewing",
  "offer_received",
  "sent_to_patient",
  "accepted",
  "rejected",
  "cancelled",
  "expired",
];

export async function POST(
  req: Request,
  props: { params: Promise<{ agencyId: string; quoteId: string }> }
) {
  try {
    const { agencyId, quoteId } = await props.params;
    await requireAgencyAccess(req, agencyId);
    const adminDb = getAdminDb();
    if (!adminDb) return NextResponse.json({ error: "DB_UNAVAILABLE" }, { status: 503 });

    const body = await req.json().catch(() => ({}));
    const status = String(body.status || "") as QuoteStatus;
    if (!ALLOWED.includes(status)) {
      return NextResponse.json({ error: "INVALID_STATUS" }, { status: 400 });
    }

    const quoteRef = adminDb.collection("agencies").doc(agencyId).collection("quotes").doc(quoteId);
    const quoteSnap = await quoteRef.get();
    if (!quoteSnap.exists) return NextResponse.json({ error: "QUOTE_NOT_FOUND" }, { status: 404 });
    const quote = quoteSnap.data() || {};
    const now = new Date().toISOString();

    await quoteRef.set({ status, updatedAt: now }, { merge: true });

    if (status === "accepted") {
      const leadId = String(quote.leadId || "");
      const acceptedClinicId = String(body.clinicId || quote.selectedClinicIds?.[0] || "");
      const siblings = await adminDb
        .collection("agencies")
        .doc(agencyId)
        .collection("quotes")
        .where("leadId", "==", leadId)
        .get();
      for (const doc of siblings.docs) {
        if (doc.id === quoteId) continue;
        const sameTreatment =
          !quote.treatmentCycleKey ||
          doc.data()?.treatmentCycleKey === quote.treatmentCycleKey ||
          doc.data()?.treatmentCategory === quote.treatmentCategory;
        if (sameTreatment) {
          await doc.ref.set({ status: "cancelled", updatedAt: now }, { merge: true });
        }
      }

      if (leadId) {
        const leadRef = adminDb.collection("agencies").doc(agencyId).collection("leads").doc(leadId);
        const leadSnap = await leadRef.get();
        const lead = leadSnap.exists ? leadSnap.data() || {} : {};
        await leadRef.set(
          {
            contactRevealedClinicId: acceptedClinicId || null,
            updatedAt: now,
          },
          { merge: true }
        );
        if (acceptedClinicId) {
          await notifyClinicsOfQuoteRequest({
            agencyId,
            leadId,
            clinicIds: [acceptedClinicId],
            treatmentCategory: quote.treatmentCategory,
            subTreatment: quote.subTreatment,
            country: quote.patientCountry || lead.country,
            language: lead.language,
            travelDate: quote.travelDate,
            contactRevealed: true,
            patientName: lead.patientName,
            patientEmail: lead.patientEmail,
            patientPhone: lead.patientPhone,
            medicalNotes: lead.aiExtractedNotes,
          });
        }
        await scheduleAndProcessAgencyLeadNotification(agencyId, leadId, { quoteId });
      }
    }

    if (status === "rejected" && quote.leadId) {
      await scheduleAndProcessAgencyLeadNotification(agencyId, String(quote.leadId), { quoteId });
    }

    return NextResponse.json({ ok: true, status });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[quote status]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "INTERNAL_ERROR" }, { status: 500 });
  }
}
