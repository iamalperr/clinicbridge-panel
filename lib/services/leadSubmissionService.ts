import { getAdminDb } from "@/lib/firebase-admin";
import { mapTreatmentText } from "@/lib/agency/treatmentTaxonomy";
import { normalizeCountryToIso } from "@/lib/agency/countryIso";
import { deriveLeadUrgency } from "@/lib/agency/leadUrgency";
import { isKnownTestLead } from "@/lib/agency/testLead";
import { resolveAgencyClinicLimit } from "@/lib/agency/agencyClinicLimit";
import { resolveAgencyConsentVersion } from "@/lib/services/agencyConsentService";
import { normalizeEmail, isValidEmail } from "@/lib/utils/emailValidation";
import { scheduleAndProcessAgencyLeadNotification } from "@/lib/services/agencyNotificationService";
import { scheduleAndProcessPatientLeadNotification } from "@/lib/services/patientNotificationService";

export interface SubmitLeadInput {
  agencyId: string;
  conversationId: string;
  clinicIds: string[];
  patientEmail: string;
  patientName?: string;
  patientPhone?: string;
  patientAge?: number;
  patientGender?: string;
  country?: string;
  language?: string;
  treatmentCategory?: string;
  treatmentSubcategory?: string;
  urgency?: string;
  conversationSummary?: string;
  aiExtractedNotes?: string;
  source?: string;
  sourceUrl?: string;
  partnerRef?: string;
  aiAssisted?: boolean;
  selectedCity?: string;
  istanbulSide?: string;
  travelDate?: string;
  /** When true, caller schedules notifications after quote persistence. */
  deferNotifications?: boolean;
}

export async function submitAgencyLead(input: SubmitLeadInput) {
  const adminDb = getAdminDb();
  if (!adminDb) {
    throw new Error("DB_UNAVAILABLE");
  }

  const {
    agencyId,
    conversationId,
    clinicIds,
    patientEmail,
    patientName,
    patientPhone,
    patientAge,
    patientGender,
    country,
    language,
    treatmentCategory,
    treatmentSubcategory,
    urgency,
    conversationSummary,
    aiExtractedNotes,
    source,
    sourceUrl,
    partnerRef,
    aiAssisted,
    selectedCity,
    istanbulSide,
    travelDate,
  } = input;

  if (!conversationId) throw new Error("CONVERSATION_ID_REQUIRED");
  if (!agencyId) throw new Error("AGENCY_ID_REQUIRED");

  // Validate Agency
  const agencySnap = await adminDb.collection("agencies").doc(agencyId).get();
  if (!agencySnap.exists || agencySnap.data()?.status !== "active") {
    throw new Error("AGENCY_NOT_FOUND");
  }
  const agencyData = agencySnap.data()!;
  
  // Load Agency Matching Config
  const matchingSnap = await adminDb.collection("agencies").doc(agencyId).collection("config").doc("matching").get();
  const matchingConfig = matchingSnap.exists ? matchingSnap.data() : null;
  const maxClinics = resolveAgencyClinicLimit({
    matchingMaxClinics:
      matchingConfig?.maxClinicsToShow === 2 ? undefined : matchingConfig?.maxClinicsToShow,
    settingsMaxClinics:
      agencyData.settings?.maxClinicsPerTreatmentRequest === 2
        ? undefined
        : agencyData.settings?.maxClinicsPerTreatmentRequest,
  });
  const routingMode = matchingConfig?.routingMode || "manual";

  // Validate Consent — version must match matching-chat / saveConsentRecord default.
  const version = resolveAgencyConsentVersion(agencyData.privacySettings);
  const {
    verifyAcceptedAgencyConsent,
    consentVerificationErrorCode,
  } = await import("@/lib/services/agencyConsentService");
  const consentCheck = await verifyAcceptedAgencyConsent(agencyId, conversationId, version);
  if (!consentCheck.ok) {
    throw new Error(consentVerificationErrorCode(consentCheck) || "CONSENT_REQUIRED");
  }

  // Validate Email
  const normalizedEmail = normalizeEmail(patientEmail);
  if (!normalizedEmail) throw new Error("PATIENT_EMAIL_REQUIRED");
  if (!isValidEmail(normalizedEmail)) throw new Error("PATIENT_EMAIL_INVALID");

  // Validate Clinics
  const uniqueClinicIds = Array.from(new Set(clinicIds || []));
  if (uniqueClinicIds.length === 0) throw new Error("CLINIC_SELECTION_REQUIRED");
  if (uniqueClinicIds.length > maxClinics) throw new Error("CLINIC_SELECTION_LIMIT_EXCEEDED");

  // Create Transaction
  // Firestore requires ALL reads before ANY writes inside a transaction.
  // Reading clinics after set(lead) was aborting every first-time quote persist.
  const result = await adminDb.runTransaction(async (transaction: any) => {
    // Idempotency: Check if a lead with this conversationId already exists
    const leadsQuery = adminDb
      .collection("agencies")
      .doc(agencyId)
      .collection("leads")
      .where("conversationId", "==", conversationId)
      .limit(1);
    const existingLeadsSnap = await transaction.get(leadsQuery);
    if (!existingLeadsSnap.empty) {
      const existing = existingLeadsSnap.docs[0];
      const existingData = existing.data() || {};
      if (
        existingData.isTest !== true &&
        isKnownTestLead({
          patientName: existingData.patientName || patientName,
          patientEmail: existingData.patientEmail || normalizedEmail,
          sourceUrl: existingData.sourceUrl || sourceUrl,
        })
      ) {
        transaction.set(existing.ref, { isTest: true, updatedAt: new Date().toISOString() }, { merge: true });
      }
      return { leadId: existing.id, agencyId, status: "already_exists" };
    }

    // Validate clinics (reads) before any writes.
    const clinicSnaps: Array<{ clinicId: string; snap: any }> = [];
    for (const clinicId of uniqueClinicIds) {
      const clinicSnap = await transaction.get(
        adminDb.collection("agencies").doc(agencyId).collection("clinics").doc(clinicId)
      );
      if (!clinicSnap.exists) {
        throw new Error("INVALID_CLINIC_SELECTION");
      }
      const clinicStatus = String(clinicSnap.data()?.status || "active").toLowerCase();
      if (clinicStatus === "inactive" || clinicStatus === "archived" || clinicStatus === "disabled") {
        throw new Error("INVALID_CLINIC_SELECTION");
      }
      clinicSnaps.push({ clinicId, snap: clinicSnap });
    }

    // Prepare Lead document
    const leadRef = adminDb.collection("agencies").doc(agencyId).collection("leads").doc();
    const now = new Date().toISOString();

    const leadData = {
      agencyId,
      clinicId: null, // Legacy support
      clinicIds: uniqueClinicIds,
      clinicRequestCount: uniqueClinicIds.length,
      patientName: patientName || null,
      patientEmail: normalizedEmail,
      patientPhone: patientPhone || null,
      patientAge: patientAge || null,
      patientGender: patientGender || null,
      country: normalizeCountryToIso(country),
      countryIso: normalizeCountryToIso(country),
      language: language || "en",
      treatmentCategory: mapTreatmentText(treatmentCategory || treatmentSubcategory || "").category || "other",
      treatmentSubcategory:
        mapTreatmentText(treatmentSubcategory || treatmentCategory || "").subTreatment || treatmentSubcategory || null,
      urgency: deriveLeadUrgency({
        travelDate,
        message: conversationSummary,
        explicit: urgency,
      }),
      conversationSummary: conversationSummary || "",
      conversationId: conversationId,
      aiExtractedNotes: aiExtractedNotes || null,
      consentStatus: "accepted", // we just verified hasConsent
      consentTimestamp: now,
      consentVersion: version,
      routingMode,
      status: routingMode === "manual" ? "waiting_for_assignment" : "new",
      statusHistory: [
        { status: routingMode === "manual" ? "waiting_for_assignment" : "new", changedAt: now, note: "Lead created and submitted" },
      ],
      source: source === "widget" || !source ? "ai_widget" : source,
      sourceUrl: sourceUrl || null,
      partnerRef: partnerRef || null,
      aiAssisted: aiAssisted !== false,
      isTest: isKnownTestLead({
        patientName,
        patientEmail: normalizedEmail,
        sourceUrl,
      }),
      selectedCity: selectedCity || null,
      istanbul_side: istanbulSide || null,
      istanbulSide: istanbulSide || null,
      travelDate: travelDate || null,
      notificationStatus: "pending",
      notificationAttempts: 0,
      createdAt: now,
      updatedAt: now,
      submittedAt: now,
    };

    transaction.set(leadRef, leadData);

    for (const { clinicId } of clinicSnaps) {
      const crRef = adminDb.collection("agencies").doc(agencyId).collection("clinic_requests").doc();
      transaction.set(crRef, {
        leadId: leadRef.id,
        agencyId,
        clinicId,
        status: "pending",
        source: source || "widget",
        createdAt: now,
        updatedAt: now,
        submittedAt: now,
      });
    }

    return {
      leadId: leadRef.id,
      agencyId,
      status: "created",
      isTest: isKnownTestLead({
        patientName,
        patientEmail: normalizedEmail,
        sourceUrl,
      }),
    };
  });

  // Post-commit: trigger notifications. Await so serverless runtimes do not
  // freeze mid-send when this path is used without quote deferral.
  // Demo and known test leads must not email clinics or the agency.
  if (result.status === "created" && !input.deferNotifications && result.isTest !== true) {
    const settled = await Promise.allSettled([
      scheduleAndProcessAgencyLeadNotification(result.agencyId, result.leadId),
      scheduleAndProcessPatientLeadNotification(result.agencyId, result.leadId),
    ]);
    for (const item of settled) {
      if (item.status === "rejected") {
        console.error(
          "[submitAgencyLead] Notification error:",
          item.reason instanceof Error ? item.reason.message : item.reason
        );
      }
    }
  }

  return result;
}
