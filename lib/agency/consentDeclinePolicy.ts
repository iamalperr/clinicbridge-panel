/**
 * After privacy consent is declined, only personal/health collection and
 * personalized matching stop. General agency questions stay answerable.
 */

const GENERAL_INFO_RE =
  /\b(who do i pay|who pays|payment|pay(?:ment)?s?|bonus|referral|invoice|receipt|how (?:does|do) (?:it|feelinhealthy) work|membership|üye|uye|ödeme|odeme|kime ödüyorum|kime oduyorum|bonus|referans|fatura|nasıl çalış|nasil calis|privacy|kvkk|gdpr|insurance|sigorta|visa|vize|interpreter|tercüman|tercuman|complaint|şikayet|sikayet|whatsapp|e-?mail|contact|iletişim|iletisim|betalen|betaling|bonus|verwijzing|zahlung|bezahlen|betalning)\b/i;

const HEALTH_OR_PERSONAL_RE =
  /\b(i need|i want|looking for|my (?:age|name|email|phone)|i am \d{1,3}|yaşım|yasim|adım|adim|tedavi olmak istiyorum|ameliyat olmak|fotoğraf|fotograf|photo|x-?ray|diagnosis|teşhis|teshis|eşleştir|eslestir|match me|klinikleri göster|show (?:me )?clinics)\b/i;

export function isGeneralAgencyInformationQuestion(message?: string | null): boolean {
  const text = String(message || "").trim();
  if (!text) return false;
  if (looksLikePersonalOrHealthDisclosure(text)) return false;
  return GENERAL_INFO_RE.test(text) || /\?$/.test(text) || /\b(what|how|why|who|when|nedir|nasıl|nasil|kim|wat|hoe|was|hur)\b/i.test(text);
}

export function looksLikePersonalOrHealthDisclosure(
  message?: string | null,
  extracted?: {
    treatment?: string | null;
    fullName?: string | null;
    firstName?: string | null;
    email?: string | null;
    phone?: string | null;
    age?: string | number | null;
    patientAge?: string | number | null;
    gender?: string | null;
    patientGender?: string | null;
  } | null
): boolean {
  if (
    extracted?.treatment ||
    extracted?.fullName ||
    extracted?.firstName ||
    extracted?.email ||
    extracted?.phone ||
    extracted?.age ||
    extracted?.patientAge ||
    extracted?.gender ||
    extracted?.patientGender
  ) {
    return true;
  }
  return HEALTH_OR_PERSONAL_RE.test(String(message || ""));
}

export function resolveAgencyPatientContact(agencyData: any): {
  contactEmail: string | null;
  whatsapp: string | null;
} {
  const settings = agencyData?.settings || {};
  const contactEmail =
    String(
      settings.patientContactEmail ||
        agencyData?.patientContactEmail ||
        agencyData?.contactEmail ||
        ""
    ).trim() || null;
  const whatsapp =
    String(settings.whatsapp || agencyData?.whatsapp || settings.patientWhatsapp || "").trim() ||
    null;
  return { contactEmail, whatsapp };
}

export function consentReofferReply(locale?: string | null): string {
  const lang = String(locale || "tr").slice(0, 2);
  if (lang === "en") {
    return "To continue with personal or health details and clinic matching, I need your privacy consent again. You can review the notice and accept if you wish.";
  }
  if (lang === "nl") {
    return "Om verder te gaan met persoonlijke of gezondheidsgegevens en kliniekmatching heb ik uw privacytoestemming opnieuw nodig. U kunt de tekst bekijken en desgewenst accepteren.";
  }
  if (lang === "de") {
    return "Um mit persönlichen oder gesundheitsbezogenen Angaben und der Klinikzuordnung fortzufahren, benötige ich erneut Ihre Datenschutzeinwilligung. Sie können den Hinweis prüfen und zustimmen, wenn Sie möchten.";
  }
  if (lang === "sv") {
    return "För att fortsätta med person- eller hälsouppgifter och klinikmatchning behöver jag ditt integritetssamtycke igen. Du kan läsa informationen och godkänna om du vill.";
  }
  return "Kişisel veya sağlık bilgisi ve klinik eşleştirmeye devam edebilmem için aydınlatma onayınıza yeniden ihtiyacım var. Metni inceleyip dilerseniz kabul edebilirsiniz.";
}
