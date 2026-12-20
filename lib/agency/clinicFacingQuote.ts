/**
 * Clinic-facing quote payload. Contact details stay hidden until the patient
 * accepts that clinic's quote.
 */

export interface ClinicFacingQuotePayload {
  leadRef: string;
  treatmentCategory: string | null;
  subTreatment: string | null;
  country: string | null;
  language: string | null;
  travelDate: string | null;
  selectedCity: string | null;
  istanbulSide: string | null;
  medicalNotes: string | null;
  attachments: string[];
  patientName?: string | null;
  patientEmail?: string | null;
  patientPhone?: string | null;
}

export function buildClinicFacingQuotePayload(input: {
  leadId: string;
  treatmentCategory?: string | null;
  subTreatment?: string | null;
  country?: string | null;
  language?: string | null;
  travelDate?: string | null;
  selectedCity?: string | null;
  istanbulSide?: string | null;
  medicalNotes?: string | null;
  attachments?: string[] | null;
  consentAccepted?: boolean;
  contactRevealed?: boolean;
  patientName?: string | null;
  patientEmail?: string | null;
  patientPhone?: string | null;
}): ClinicFacingQuotePayload {
  const payload: ClinicFacingQuotePayload = {
    leadRef: String(input.leadId || ""),
    treatmentCategory: input.treatmentCategory || null,
    subTreatment: input.subTreatment || null,
    country: input.country || null,
    language: input.language || null,
    travelDate: input.travelDate || null,
    selectedCity: input.selectedCity || null,
    istanbulSide: input.istanbulSide || null,
    medicalNotes: input.consentAccepted ? input.medicalNotes || null : null,
    attachments: input.consentAccepted && Array.isArray(input.attachments) ? input.attachments : [],
  };
  if (input.contactRevealed) {
    payload.patientName = input.patientName || null;
    payload.patientEmail = input.patientEmail || null;
    payload.patientPhone = input.patientPhone || null;
  }
  return payload;
}

export function clinicFacingQuoteContainsContact(payload: ClinicFacingQuotePayload): boolean {
  return Boolean(payload.patientName || payload.patientEmail || payload.patientPhone);
}
