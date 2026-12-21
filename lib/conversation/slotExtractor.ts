/**
 * Deterministic, locale-aware entity and slot extractor.
 * High-performance extractor for dates, times, visit types, names, contact info,
 * canonical treatments, information types, contact targets, and corrections.
 */

import { ConversationSlots, VisitType, InformationType, ContactTarget } from "./types";
import { AppointmentDateValidator } from "../skills/AppointmentDateValidator";
import {
  canonicalResolveAppointmentDate,
  composeDayWithPendingAppointmentDate,
  isBareDayOfMonthMessage,
  isPendingDayCompletionEligible,
  withPendingDayEligibility,
  type PendingAppointmentDate,
} from "../appointment/canonicalAppointmentDate";
import {
  clinicLocalDayAfterTomorrowIso,
  clinicLocalTodayIso,
  clinicLocalTomorrowIso,
  resolveWeekdayFromMessage,
} from "./resolveWeekdayDate";
import { detectPreferredContactMethod } from "@/lib/contact-request/intent";
import { normalizeTurkishSpokenTemporal } from "./turkishSpokenNumbers";
import { detectEmailDecline, mentionsEmail, normalizeSpokenEmail } from "./emailCollection";
import {
  isQuestionClause,
  parseFullNameSlot,
  parsePhoneSlot,
  parseSurnameCorrection,
  resolveClockMeridiem,
  selectPendingClockCandidate,
  splitUtteranceClauses,
  statementClauses,
  summarizeSlotResult,
  toSlotInput,
  type MeridiemContext,
  type SlotOutcomes,
} from "./slotParsing";

export { looksLikeRequestPhrase, isPlausiblePatientFullName } from "./slotParsing";

export interface ExtractSlotsOptions {
  /** Clinic hours used to read 12-hour-ambiguous clocks ("saat iki"). Omitted → literal 24h reading. */
  meridiem?: MeridiemContext;
  /**
   * "Soyadım Kaya olacaktı" replaces the last word of the collected full name. Opt-in: callers
   * that persist first/last name separately from the full name must not receive a partial edit.
   */
  surnameCorrection?: boolean;
}

export interface ParsedTimeResult {
  time: string;
  rawText: string;
  timePreference?: string;
  /** Hour 1–11 with no daypart, am/pm or zero-padded 24h form: it could mean either half of the day. */
  clockAmbiguous?: boolean;
}

/** Unicode-safe word test: JS `\b` is ASCII-only and fails around ç ğ ı ö ş ü. */
function hasWord(text: string, alternatives: string): boolean {
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${alternatives})(?![\\p{L}\\p{N}])`, "iu").test(text);
}

/** "ayın 15", "ayın 15'i" as a whole reply (digit view) → 15. */
function dayOfPendingMonthReply(temporalRaw: string): number | null {
  const match = temporalRaw
    .trim()
    .match(/^ay[ıi]n\s+(\d{1,2})(?:['’]?(?:si|sı|su|sü|i|ı|u|ü|inde|ında|unda|ünde|sinde|sında|sunda|sünde|nde|nda))?\s*(?:olsun|uygun|lütfen|lutfen)?[.!]?$/iu);
  if (!match) return null;
  const day = parseInt(match[1], 10);
  return day >= 1 && day <= 31 ? day : null;
}

const MONTHS_TR: Record<string, number> = {
  ocak: 1, şubat: 2, subat: 2, mart: 3, nisan: 4, mayıs: 5, mayis: 5, haziran: 6,
  temmuz: 7, ağustos: 8, agustos: 8, eylül: 9, eylul: 9, ekim: 10, kasım: 11, kasim: 11, aralık: 12, aralik: 12
};

const MONTHS_EN: Record<string, number> = {
  january: 1, feb: 2, february: 2, march: 3, april: 4, may: 5, june: 6,
  july: 7, aug: 8, august: 8, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12
};

export type ParsedAppointmentDateResult =
  | {
      status: "complete";
      isoDate: string;
      rawText: string;
      weekday?: string;
      yearExplicit: boolean;
    }
  | {
      status: "partial_month";
      pending: PendingAppointmentDate;
      rawText: string;
    }
  | {
      status: "invalid_calendar";
      rawText: string;
    }
  | {
      /** "ayın beşi" after the 5th has passed: this month or next is the caller's choice. */
      status: "ambiguous";
      rawText: string;
      reason: "DATE_DAY_OF_MONTH_PASSED";
    };

export interface CanonicalTreatment {
  id: string;
  displayName: {
    tr: string;
    en: string;
  };
  keywords: string[];
}

export const CANONICAL_TREATMENTS: CanonicalTreatment[] = [
  {
    id: "composite_filling",
    displayName: { tr: "Kompozit Dolgu", en: "Composite Filling" },
    keywords: [
      "composite filling", "kompozit dolgu", "composite", "kompozit", "filling", "dolgu",
      "estetik dolgu", "beyaz dolgu", "amalgam dolgu", "tooth filling", "dental filling",
      "zahnfüllung", "plombage", "obturation", "حشوة الأسنان", "حشوة اسنان"
    ]
  },
  {
    id: "implant",
    displayName: { tr: "Diş İmplantı", en: "Dental Implant" },
    keywords: [
      "implant", "dental implant", "diş implantı", "dis implanti", "implant tedavisi", "vidalı diş",
      "vidali dis", "all on 4", "all on 6", "all-on-4", "all-on-6", "straumann", "nobel",
      "zahnimplantat", "zahnimplantate", "implantat", "implantate",
      "implant dentaire", "implants dentaires",
      "زراعة الأسنان", "زراعة اسنان", "زرع الأسنان", "زرع اسنان", "غرسات الأسنان",
      "зубной имплант", "имплантация"
    ]
  },
  {
    id: "zirconium",
    displayName: { tr: "Zirkonyum Kaplama", en: "Zirconium Crown" },
    keywords: [
      "zirkonyum", "zirconium", "zirconia", "zirkon kaplama", "zirconia crown", "zirkon",
      "zirkonkrone", "couronne zircone", "زركونيا", "تيجان الزركونيا", "زركون"
    ]
  },
  {
    id: "teeth_whitening",
    displayName: { tr: "Diş Beyazlatma", en: "Teeth Whitening" },
    keywords: [
      "diş beyazlatma", "dis beyazlatma", "teeth whitening", "tooth whitening", "whitening", "bleaching", "lazerle beyazlatma", "office bleaching",
      "zahnaufhellung", "blanchiment dentaire", "blanchiment des dents", "تبييض الأسنان", "تبييض اسنان", "отбеливание зубов"
    ]
  },
  {
    id: "root_canal",
    displayName: { tr: "Kanal Tedavisi", en: "Root Canal" },
    keywords: [
      "kanal tedavisi", "root canal", "endodonti", "endodontics", "kanal",
      "wurzelbehandlung", "wurzelkanalbehandlung", "traitement de canal", "endodontie",
      "علاج العصب", "سحب عصب", "علاج جذور الأسنان"
    ]
  },
  {
    id: "veneer",
    displayName: { tr: "Lamine Kaplama", en: "Veneer" },
    keywords: [
      "lamine", "laminate", "veneer", "veneers", "yaprak porselen", "porcelain veneer", "lamina", "e-max", "emax",
      "furnier", "verblendschalen", "facette dentaire", "facettes dentaires", "facette",
      "فينير", "عدسات الأسنان", "لومينير"
    ]
  },
  {
    id: "smile_design",
    displayName: { tr: "Gülüş Tasarımı", en: "Smile Design" },
    keywords: [
      "gülüş tasarımı", "gulus tasarimi", "smile design", "hollywood smile", "estetik gülüş",
      "lächeln-design", "conception du sourire", "sourire hollywoodien", "ابتسامة هوليود", "تصميم الابتسامة"
    ]
  },
  {
    id: "orthodontics",
    displayName: { tr: "Ortodonti / Şeffaf Plak", en: "Orthodontics / Aligners" },
    keywords: [
      "ortodonti", "orthodontics", "şeffaf plak", "seffaf plak", "invisalign", "aligners", "diş teli", "braces",
      "kieferorthopädie", "zahnspange", "appareil dentaire", "تقويم الأسنان", "تقويم اسنان"
    ]
  },
  {
    id: "crown",
    displayName: { tr: "Porselen Kaplama / Kron", en: "Crown" },
    keywords: [
      "kaplama", "crown", "dental crown", "kron", "porselen kaplama", "porselen diş",
      "zahnkrone", "krone", "couronne dentaire", "couronne", "تاج الأسنان", "تلبيس الأسنان", "تلبيسة"
    ]
  },
  {
    id: "tooth_extraction",
    displayName: { tr: "Diş Çekimi", en: "Tooth Extraction" },
    keywords: [
      "diş çekimi", "dis cekimi", "tooth extraction", "extraction", "extractions", "çekim", "cekim",
      "20lik diş", "20'lik diş", "yirmilik diş", "wisdom tooth",
      "zahnextraktion", "zahn ziehen", "weisheitszahn", "extraction dentaire", "dent de sagesse",
      "خلع الأسنان", "قلع الضرس", "ضرس العقل"
    ]
  },
  {
    id: "denture",
    displayName: { tr: "Diş Protezi", en: "Denture" },
    keywords: [
      "protez", "denture", "damak", "total protez", "hareketli protez"
    ]
  },
  {
    id: "hair_transplant",
    displayName: { tr: "Saç Ekimi", en: "Hair Transplant" },
    keywords: [
      "saç ekimi", "sac ekimi", "saç ekim", "sac ekim", "saçekimi", "sacekim",
      "hair transplant", "hair transplantation", "fue", "dhi",
      "haartransplantatie", "haartransplant", "hårtransplantation", "hårtransplant",
      "haartransplantation"
    ]
  },
  {
    id: "aesthetic_surgery",
    displayName: { tr: "Estetik Cerrahi", en: "Aesthetic Surgery" },
    keywords: [
      "estetik", "aesthetic", "plastik cerrahi",
      "meme büyütme", "meme buyutme", "göğüs büyütme", "gogus buyutme",
      "breast augmentation", "breast enlargement", "breast implant",
      "popo büyütme", "popo buyutme", "kalça büyütme", "kalca buyutme",
      "bbl", "brazilian butt", "butt lift", "butt augmentation",
      "liposuction", "lipo", "yağ aldırma", "yag aldirma",
      "botoks", "botox", "dolgu", "filler"
    ]
  },
  {
    id: "rhinoplasty",
    displayName: { tr: "Burun Estetiği", en: "Rhinoplasty" },
    keywords: [
      "burun estetiği", "burun estetigi", "rhinoplasty", "rinoplasti"
    ]
  },
  {
    id: "blepharoplasty",
    displayName: { tr: "Göz Kapağı Estetiği", en: "Blepharoplasty" },
    keywords: [
      "göz kapağı", "goz kapagi", "blepharoplasty", "blefaroplasti"
    ]
  },
  {
    id: "consultation",
    displayName: { tr: "Muayene / Danışma", en: "Consultation / Checkup" },
    keywords: [
      "muayene", "consultation", "checkup", "check-up", "kontrol", "danışma"
    ]
  }
];

export class SlotExtractor {
  /**
   * Extract all identifiable slots and entities from a message, optionally in context of previous slots and expectedSlot
   */
  public static extractSlots(
    message: string,
    existingSlots: Partial<ConversationSlots> = {},
    locale: string = "tr",
    timeZone: string = "Europe/Istanbul",
    expectedSlot?: string,
    now: Date = new Date(),
    options: ExtractSlotsOptions = {}
  ): {
    extracted: Partial<ConversationSlots>;
    isCorrection: boolean;
    correctedSlotKey?: keyof ConversationSlots;
    invalidEmailAttempt?: boolean;
    allInfoProvidedIntent?: boolean;
    /** Value-free per-slot parse outcomes (status + reason code) for routing and telemetry. */
    slotOutcomes?: SlotOutcomes;
  } {
    const raw = (message || "").trim();
    if (!raw) return { extracted: {}, isCorrection: false, slotOutcomes: {} };
    const slotOutcomes: SlotOutcomes = {};

    const lower = raw.toLowerCase();
    // Date/time parsers read spoken Turkish numbers through their digit view;
    // identical to `raw` when the message has no anchored number words.
    const temporalRaw = normalizeTurkishSpokenTemporal(raw);
    const temporalLower = temporalRaw.toLowerCase();
    const extracted: Partial<ConversationSlots> = {};
    let isCorrection = false;
    let correctedSlotKey: keyof ConversationSlots | undefined;
    let invalidEmailAttempt = false;

    // 0. "Provided all information now" / "Tüm bilgileri verdim" Check
    if (this.isAllInfoProvided(lower)) {
      return {
        extracted: {},
        isCorrection: false,
        allInfoProvidedIntent: true,
        slotOutcomes: {},
      };
    }

    // 1. Correction Detection (e.g. "1 Ağustos değil 3 Ağustos olsun", "Use sadia.new@hotmail.com instead")
    const correctionCheck = this.parseCorrection(temporalRaw, temporalLower, locale, timeZone, now);
    if (correctionCheck.isCorrection) {
      isCorrection = true;
      correctedSlotKey = correctionCheck.slotKey;
      Object.assign(extracted, correctionCheck.slots);
    }

    // 2. Email Extraction & Validation
    // Dictated addresses are normalized only in email context (pending email question, or the
    // message names email); an explicit decline is a disposition, never a malformed attempt.
    const expectingEmail = expectedSlot === "email";
    const typedEmail = this.parseEmail(raw);
    const emailRes =
      typedEmail ??
      (expectingEmail || mentionsEmail(raw) ? normalizeSpokenEmail(raw) : null);
    if (emailRes) {
      extracted.email = emailRes;
      slotOutcomes.email = { status: "filled", reasonCode: typedEmail ? "EMAIL_TYPED" : "EMAIL_DICTATED", confidence: "high" };
    } else if (
      detectEmailDecline(raw, { expectingEmail }) ||
      // "E-posta vermek istemiyorum. Randevum yine oluşturulabilir mi?" — the decline clause stands on its own.
      (statementClauses(raw).hadQuestion &&
        splitUtteranceClauses(raw).some((clause) => !isQuestionClause(clause) && detectEmailDecline(clause, { expectingEmail })))
    ) {
      extracted.emailDeclined = true;
      slotOutcomes.email = { status: "declined", reasonCode: "EMAIL_DECLINED" };
    } else if (
      expectedSlot === "email" ||
      (raw.includes("@") && !raw.includes(" ")) ||
      /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\b/.test(raw)
    ) {
      // User sent an incomplete or malformed email
      invalidEmailAttempt = true;
      slotOutcomes.email = { status: "rejected", reasonCode: "EMAIL_MALFORMED" };
    }

    // 3. Time hint for combined date+time phrases ("Saturday 3pm")
    const timeHintRes = !extracted.preferredTime ? this.parseTime(temporalRaw, temporalLower) : null;

    // 4. Date Extraction (if not already extracted by correction)
    let composedFromPendingDay = false;
    if (!extracted.preferredDate && !extracted.pendingAppointmentDate && !extracted.invalidCivilDate) {
      // 4a. Bare day-of-month ONLY when pending is day-eligible AND expectedSlot is preferredDate
      const pending = existingSlots.pendingAppointmentDate as PendingAppointmentDate | undefined;
      // After "O ayın hangi günü?", "ayın on beşi" is a day of the PENDING month, never this month.
      const bareDay = pending ? isBareDayOfMonthMessage(temporalRaw) ?? dayOfPendingMonthReply(temporalRaw) : null;
      const dayEligible = isPendingDayCompletionEligible({
        pending,
        expectedSlot,
        hasResolvedDate: Boolean(existingSlots.preferredDate),
      });
      if (pending && bareDay != null && dayEligible) {
        const composed = composeDayWithPendingAppointmentDate({
          day: bareDay,
          pending,
          clinicTimeZone: timeZone,
          now,
        });
        if (composed.status === "complete") {
          const weekdayInfo = AppointmentDateValidator.getCanonicalWeekday({
            isoDate: composed.isoDate,
            timeZone,
          });
          extracted.preferredDate = composed.isoDate;
          extracted.date = composed.isoDate;
          extracted.rawDateText = raw;
          extracted.preferredWeekday = weekdayInfo.weekdayTr;
          extracted.pendingAppointmentDate = undefined;
          composedFromPendingDay = true;
        } else if (composed.status === "invalid_calendar") {
          extracted.invalidCivilDate = true;
          extracted.rawDateText = raw;
          composedFromPendingDay = true;
        }
      } else {
        const dateRes = this.parseDate(
          temporalRaw,
          temporalLower,
          timeZone,
          now,
          timeHintRes?.time || null
        );
        if (dateRes) {
          if (dateRes.status === "complete") {
            extracted.preferredDate = dateRes.isoDate;
            extracted.date = dateRes.isoDate;
            extracted.rawDateText = dateRes.rawText;
            extracted.preferredWeekday = dateRes.weekday;
            extracted.pendingAppointmentDate = undefined;
          } else if (dateRes.status === "partial_month") {
            extracted.pendingAppointmentDate = withPendingDayEligibility(
              dateRes.pending,
              true
            );
            extracted.rawDateText = dateRes.rawText;
            extracted.preferredDate = undefined;
            extracted.date = undefined;
          } else if (dateRes.status === "invalid_calendar") {
            extracted.invalidCivilDate = true;
            extracted.rawDateText = dateRes.rawText;
          } else if (dateRes.status === "ambiguous") {
            slotOutcomes.preferredDate = { status: "ambiguous", reasonCode: dateRes.reason };
          }
        }
      }
    }
    if (extracted.preferredDate) {
      slotOutcomes.preferredDate = { status: "filled", reasonCode: "DATE_RESOLVED", confidence: "high" };
    } else if (extracted.pendingAppointmentDate) {
      slotOutcomes.preferredDate = { status: "ambiguous", reasonCode: "DATE_PARTIAL_MONTH" };
    } else if (extracted.invalidCivilDate) {
      slotOutcomes.preferredDate = { status: "rejected", reasonCode: "DATE_INVALID_CALENDAR" };
    }

    // 5. Time Extraction — skip when message was only a day numeral composing pending month
    // Also: during preferredDate collection, bare numerals must not be reinterpreted as HH:00
    // (stale/ineligible pending day replies would otherwise become 05:00).
    if (!extracted.preferredTime && !composedFromPendingDay) {
      const bareForTimeGuard = isBareDayOfMonthMessage(temporalRaw);
      const skipBareAsTime = bareForTimeGuard != null && expectedSlot === "preferredDate";
      if (!skipBareAsTime) {
        const timeRes = timeHintRes || this.parseTime(temporalRaw, temporalLower);
        const meridiem = options.meridiem;
        const pendingClock = meridiem?.pendingCandidates?.length
          ? selectPendingClockCandidate(raw, meridiem.pendingCandidates, timeRes?.time ?? null)
          : null;
        if (pendingClock) {
          extracted.preferredTime = pendingClock;
          extracted.time = pendingClock;
          extracted.rawTimeText = timeRes?.rawText ?? raw;
          extracted.timePreference = "specific";
          slotOutcomes.preferredTime = { status: "filled", reasonCode: "TIME_MERIDIEM_FROM_REPLY", confidence: "high" };
        } else if (timeRes) {
          let time = timeRes.time;
          let outcome: SlotOutcomes["preferredTime"] = {
            status: "filled",
            reasonCode: timeRes.timePreference === "specific" ? "TIME_EXPLICIT" : "TIME_DAYPART",
            confidence: "high",
          };
          if (timeRes.clockAmbiguous && meridiem) {
            const resolved = resolveClockMeridiem(time, {
              ...meridiem,
              isoDate: extracted.preferredDate ?? existingSlots.preferredDate ?? null,
            });
            if (resolved.status === "filled") {
              time = resolved.value;
              outcome = summarizeSlotResult(resolved);
            } else {
              outcome = summarizeSlotResult(resolved, {
                clockCandidates: resolved.status === "ambiguous" ? resolved.candidates : undefined,
              });
            }
          }
          if (outcome.status === "filled") {
            extracted.preferredTime = time;
            extracted.time = time;
            extracted.rawTimeText = timeRes.rawText;
            extracted.timePreference = timeRes.timePreference;
          }
          slotOutcomes.preferredTime = outcome;
        }
      }
    }

    // 5. Visit Type Extraction (ilk gelişimiz, kontrol vb.)
    if (!extracted.visitType) {
      const visitRes = this.parseVisitType(lower);
      if (visitRes) {
        extracted.visitType = visitRes;
      }
    }

    // 6. Treatment Entity Extraction (Canonicalized) — preserve all mentioned procedures
    let treatmentMatches: Array<{ id: string; matchedRaw: string; index: number }> = [];
    if (!extracted.treatment) {
      treatmentMatches = this.parseAllCanonicalTreatments(lower);
      if (treatmentMatches.length > 0) {
        extracted.treatment = treatmentMatches[0].id;
        extracted.rawTreatmentText = treatmentMatches.map((t) => t.matchedRaw).join(", ");
        if (treatmentMatches.length > 1) {
          extracted.additionalTreatments = treatmentMatches.slice(1).map((t) => t.id);
        }
      }
    }

    // 7. Information Type Extraction (price, duration, recovery, etc.)
    const infoType = this.parseInformationType(lower);
    if (infoType) {
      extracted.informationType = infoType;
    }

    // 8. Contact Target Extraction (clinic_team, doctor, whatsapp, phone)
    const contactTarget = this.parseContactTarget(lower);
    if (contactTarget) {
      extracted.contactTarget = contactTarget;
    }

    // 8b. Preferred contact method for handoff (patient preference ≠ clinic capability)
    const preferred = detectPreferredContactMethod(lower);
    if (preferred && preferred !== "unspecified") {
      extracted.preferredContactMethod = preferred;
    }

    // 9. Currency Extraction
    const currency = this.parseCurrency(raw, lower);
    if (currency) {
      extracted.priceCurrency = currency;
      extracted.currency = currency;
    }

    // 10. Phone Extraction — an ambiguous spoken grouping is reported, never picked.
    const phoneSlot = parsePhoneSlot(toSlotInput(raw));
    if (phoneSlot.status === "filled") {
      extracted.phone = phoneSlot.value;
    }
    if (phoneSlot.status !== "rejected" || phoneSlot.reasonCode === "PHONE_INVALID" || expectedSlot === "phone") {
      slotOutcomes.phone = summarizeSlotResult(phoneSlot);
    }

    // 11. Age Extraction
    const ageRes = this.parseAge(raw, lower, expectedSlot);
    if (ageRes !== null) {
      extracted.age = ageRes;
      extracted.patientAge = ageRes;
    }

    // 12. Gender Extraction
    const genderRes = this.parseGender(lower, expectedSlot);
    if (genderRes) {
      extracted.gender = genderRes;
      extracted.patientGender = genderRes;
    }

    // 13. Name Extraction
    //
    // Runs after age and gender so an unlabelled phrase is only read as a name
    // when the message is genuinely about the patient's identity: either a name
    // was asked for, or the same message also carries an age or a gender (the
    // "Can Yılmaz, Erkek, 27" form). A message that names a treatment is never
    // mined for a name, so a request like "implant yaptırmak istiyorum" cannot
    // become a patient name.
    if (!extracted.fullName && !extracted.firstName) {
      const expectsName =
        expectedSlot === "fullName" || expectedSlot === "name" || expectedSlot === "patientName";
      const hasIdentitySignal =
        extracted.patientAge !== undefined || Boolean(extracted.patientGender);
      const mentionsTreatment = Boolean(extracted.treatment || extracted.rawTreatmentText);
      // When the name is the expected answer, a treatment keyword alone (a surname such as
      // "Kanal") does not block the parse; request phrases are still rejected token-wise.
      const allowBareName = expectsName || (hasIdentitySignal && !mentionsTreatment);

      const nameSlot = parseFullNameSlot(toSlotInput(raw), { allowBare: allowBareName });
      if (nameSlot.status === "filled") {
        const nameRes = nameSlot.value;
        extracted.fullName = nameRes.fullName;
        extracted.firstName = nameRes.firstName;
        extracted.lastName = nameRes.lastName;
        extracted.patientName = nameRes.fullName;
        if (treatmentMatches.length > 0) {
          this.dropTreatmentsInsideName(extracted, treatmentMatches, nameRes.fullName);
        }
      }
      const surnameEdit =
        nameSlot.status === "filled" || !options.surnameCorrection
          ? null
          : parseSurnameCorrection(toSlotInput(raw), existingSlots.fullName);
      if (surnameEdit?.status === "filled") {
        extracted.fullName = surnameEdit.value.fullName;
        extracted.firstName = surnameEdit.value.firstName;
        extracted.lastName = surnameEdit.value.lastName;
        extracted.patientName = surnameEdit.value.fullName;
        slotOutcomes.fullName = summarizeSlotResult(surnameEdit);
      } else if (nameSlot.status === "filled" || expectsName) {
        slotOutcomes.fullName = summarizeSlotResult(nameSlot);
      }
    }

    // 14. Country Extraction
    const countryRes = this.parseCountry(lower, expectedSlot, raw);
    if (countryRes) {
      extracted.country = countryRes;
      extracted.patientCountry = countryRes;
    }

    // 15. Travel Date / Timeframe Extraction
    const travelDateRes = this.parseTravelDate(raw, lower, expectedSlot);
    if (travelDateRes) {
      extracted.travelDate = travelDateRes;
      extracted.travelDateText = travelDateRes;
    }

    // 16. KVKK Consent
    if (this.isKvkkConsent(lower)) {
      extracted.kvkkConsent = true;
    }

    // Expected slot with no evidence at all: an explicit, value-free "not found".
    if (extracted.treatment) {
      slotOutcomes.treatment = { status: "filled", reasonCode: "TREATMENT_MATCHED", confidence: "high" };
    } else if (expectedSlot === "treatment") {
      slotOutcomes.treatment = { status: "rejected", reasonCode: "TREATMENT_NOT_FOUND" };
    }
    if (extracted.preferredTime && !slotOutcomes.preferredTime) {
      slotOutcomes.preferredTime = { status: "filled", reasonCode: "TIME_EXPLICIT", confidence: "high" };
    }
    if (expectedSlot === "preferredDate" && !slotOutcomes.preferredDate) {
      slotOutcomes.preferredDate = { status: "rejected", reasonCode: "DATE_NOT_FOUND" };
    }
    if (expectedSlot === "preferredTime" && !slotOutcomes.preferredTime) {
      slotOutcomes.preferredTime = { status: "rejected", reasonCode: "TIME_NOT_FOUND" };
    }
    if (expectedSlot === "email" && !slotOutcomes.email) {
      slotOutcomes.email = { status: "rejected", reasonCode: "EMAIL_NOT_FOUND" };
    }

    return {
      extracted,
      isCorrection,
      correctedSlotKey,
      invalidEmailAttempt,
      allInfoProvidedIntent: false,
      slotOutcomes,
    };
  }

  /**
   * A treatment keyword that sits inside the patient's own name ("Ahmet Kanal") is a
   * surname, not a procedure request.
   */
  private static dropTreatmentsInsideName(
    extracted: Partial<ConversationSlots>,
    matches: Array<{ id: string; matchedRaw: string; index: number }>,
    fullName: string
  ): void {
    const nameKey = SlotExtractor.normalizeForKeywordMatch(fullName);
    const nameWords = new Set(nameKey.split(/\s+/));
    const kept = matches.filter((m) => {
      const kw = SlotExtractor.normalizeForKeywordMatch(m.matchedRaw);
      return !kw.split(/\s+/).every((w) => nameWords.has(w));
    });
    if (kept.length === matches.length) return;
    if (kept.length === 0) {
      delete extracted.treatment;
      delete extracted.rawTreatmentText;
      delete extracted.additionalTreatments;
      return;
    }
    extracted.treatment = kept[0].id;
    extracted.rawTreatmentText = kept.map((t) => t.matchedRaw).join(", ");
    if (kept.length > 1) extracted.additionalTreatments = kept.slice(1).map((t) => t.id);
    else delete extracted.additionalTreatments;
  }

  /**
   * Check if patient says they already provided all details
   */
  public static isAllInfoProvided(lower: string): boolean {
    return /\b(provided all information now|provided all info|gave all info|all information provided|given all details|all details provided|sent all details|tüm bilgileri verdim|tum bilgileri verdim|hepsini verdim|tümünü paylaştım|bilgileri paylaştım|bilgilerimi verdim)\b/i.test(
      lower
    );
  }

  /**
   * Parse slot corrections like "X değil Y olsun", "Use sadia.new@hotmail.com instead"
   */
  public static parseCorrection(
    raw: string,
    lower: string,
    locale: string = "tr",
    timeZone: string = "Europe/Istanbul",
    now: Date = new Date()
  ): { isCorrection: boolean; slotKey?: keyof ConversationSlots; slots: Partial<ConversationSlots> } {
    const slots: Partial<ConversationSlots> = {};

    // Pattern A: "X değil Y olsun" / "X değil Y" (Date / Time / Name / Phone)
    const degilMatch = lower.match(/(.+?)\s+değil[,\s]+(.+?)(?:\s+olsun|\s+lütfen|\.|$)/i) ||
      lower.match(/(.+?)\s+degil[,\s]+(.+?)(?:\s+olsun|\s+lutfen|\.|$)/i);

    if (degilMatch) {
      const targetPhrase = degilMatch[2].trim();
      const dateRes = this.parseDate(targetPhrase, targetPhrase.toLowerCase(), timeZone, now);
      if (dateRes?.status === "complete") {
        slots.preferredDate = dateRes.isoDate;
        slots.date = dateRes.isoDate;
        slots.rawDateText = dateRes.rawText;
        slots.preferredWeekday = dateRes.weekday;
        slots.pendingAppointmentDate = undefined;
        return { isCorrection: true, slotKey: "preferredDate", slots };
      }
      if (dateRes?.status === "partial_month") {
        slots.pendingAppointmentDate = withPendingDayEligibility(dateRes.pending, true);
        slots.rawDateText = dateRes.rawText;
        slots.preferredDate = undefined;
        slots.date = undefined;
        return { isCorrection: true, slotKey: "pendingAppointmentDate", slots };
      }
      if (dateRes?.status === "invalid_calendar") {
        slots.invalidCivilDate = true;
        slots.rawDateText = dateRes.rawText;
        return { isCorrection: true, slotKey: "preferredDate", slots };
      }

      const timeRes = this.parseTime(targetPhrase, targetPhrase.toLowerCase());
      if (timeRes) {
        slots.preferredTime = timeRes.time;
        slots.time = timeRes.time;
        slots.rawTimeText = timeRes.rawText;
        return { isCorrection: true, slotKey: "preferredTime", slots };
      }
    }

    // Pattern B: English "Use X instead", "Change date to X", "Actually X", "Make it X"
    const enChangeMatch = lower.match(/(?:use|change date to|change time to|change to|actually|make it)\s+(.+?)(?:instead|\.|$)/i);
    if (enChangeMatch) {
      const targetPhrase = enChangeMatch[1].trim();

      const emailMatch = this.parseEmail(targetPhrase);
      if (emailMatch) {
        slots.email = emailMatch;
        return { isCorrection: true, slotKey: "email", slots };
      }

      const phoneMatch = this.parsePhone(targetPhrase);
      if (phoneMatch) {
        slots.phone = phoneMatch;
        return { isCorrection: true, slotKey: "phone", slots };
      }

      const dateRes = this.parseDate(targetPhrase, targetPhrase.toLowerCase(), timeZone, now);
      if (dateRes?.status === "complete") {
        slots.preferredDate = dateRes.isoDate;
        slots.date = dateRes.isoDate;
        slots.rawDateText = dateRes.rawText;
        slots.preferredWeekday = dateRes.weekday;
        slots.pendingAppointmentDate = undefined;
        return { isCorrection: true, slotKey: "preferredDate", slots };
      }
      if (dateRes?.status === "partial_month") {
        slots.pendingAppointmentDate = withPendingDayEligibility(dateRes.pending, true);
        slots.rawDateText = dateRes.rawText;
        slots.preferredDate = undefined;
        slots.date = undefined;
        return { isCorrection: true, slotKey: "pendingAppointmentDate", slots };
      }
      if (dateRes?.status === "invalid_calendar") {
        slots.invalidCivilDate = true;
        slots.rawDateText = dateRes.rawText;
        return { isCorrection: true, slotKey: "preferredDate", slots };
      }

      const timeRes = this.parseTime(targetPhrase, targetPhrase.toLowerCase());
      if (timeRes) {
        slots.preferredTime = timeRes.time;
        slots.time = timeRes.time;
        slots.rawTimeText = timeRes.rawText;
        return { isCorrection: true, slotKey: "preferredTime", slots };
      }
    }

    return { isCorrection: false, slots: {} };
  }

  /**
   * Parse canonical treatment entity from text
   */
  /**
   * Normalize Turkish/locale text for keyword matching.
   * Critical: Turkish "İ".toLowerCase() becomes "i" + combining dot (i̇),
   * which does NOT match ASCII "implant". Fold that to plain "i".
   */
  public static normalizeForKeywordMatch(text: string): string {
    return String(text || "")
      .toLocaleLowerCase("tr-TR")
      .replace(/\u0307/g, "") // strip combining dot above from İ→i̇
      .normalize("NFC");
  }

  public static parseCanonicalTreatment(lower: string): { id: string; matchedRaw: string } | null {
    const all = SlotExtractor.parseAllCanonicalTreatments(lower);
    return all.length > 0 ? all[0] : null;
  }

  /**
   * Match all canonical treatments mentioned in text, ordered by first appearance.
   * Prevents catalog-order "last/first wins" from silently discarding procedures
   * (e.g. "Crown, root canal, extraction and whitening" → only whitening).
   */
  public static parseAllCanonicalTreatments(
    lower: string
  ): Array<{ id: string; matchedRaw: string; index: number }> {
    const haystack = SlotExtractor.normalizeForKeywordMatch(lower);
    const found = new Map<string, { id: string; matchedRaw: string; index: number }>();
    const isWordChar = (c: string) => /[\p{L}\p{N}]/u.test(c);

    for (const t of CANONICAL_TREATMENTS) {
      for (const kw of t.keywords) {
        const kwLower = SlotExtractor.normalizeForKeywordMatch(kw);
        const isArabic = /[\u0600-\u06FF]/.test(kwLower);
        let idx = -1;

        if (isArabic) {
          idx = haystack.indexOf(kwLower);
        } else {
          // Exact word match, plus common English plurals ("implants", "veneers")
          // so Q&A wording still yields treatment context for booking carry-forward.
          const variants = [kwLower];
          if (!kwLower.endsWith("s")) variants.push(`${kwLower}s`);

          for (const variant of variants) {
            let from = 0;
            while (from <= haystack.length) {
              const probe = haystack.indexOf(variant, from);
              if (probe === -1) break;
              const charBefore = probe > 0 ? haystack[probe - 1] : " ";
              const charAfter =
                probe + variant.length < haystack.length
                  ? haystack[probe + variant.length]
                  : " ";
              if (!isWordChar(charBefore) && !isWordChar(charAfter)) {
                idx = probe;
                break;
              }
              from = probe + 1;
            }
            if (idx !== -1) break;
          }
        }

        if (idx === -1) continue;
        const prev = found.get(t.id);
        if (!prev || idx < prev.index) {
          found.set(t.id, { id: t.id, matchedRaw: kw, index: idx });
        }
      }
    }

    return Array.from(found.values()).sort((a, b) => a.index - b.index);
  }

  /**
   * Human-readable multi-treatment label for notes / clinic notification.
   */
  public static formatMultiTreatmentLabel(
    treatmentIds: string[],
    locale: string = "en"
  ): string {
    const isTr = locale.toLowerCase().startsWith("tr");
    return treatmentIds
      .map((id) => {
        const t = CANONICAL_TREATMENTS.find((c) => c.id === id);
        if (!t) return id;
        return isTr ? t.displayName.tr : t.displayName.en;
      })
      .filter(Boolean)
      .join(", ");
  }

  /**
   * Parse time preference (exact 24h clock, e.g. 14:00, or fuzzy: sabah, öğleden sonra, morning, afternoon).
   * An hour 1–11 without daypart / am-pm / zero padding is returned literally with
   * `clockAmbiguous`, so callers holding clinic hours can resolve or ask instead of guessing.
   */
  public static parseTime(raw: string, lower: string): ParsedTimeResult | null {
    const hhmm = (h: number, m: string | number) => `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
    const isAmbiguousHour = (hourText: string, h: number, meridiem?: string) =>
      !meridiem && h >= 1 && h <= 11 && !hourText.startsWith("0");

    // "öğleden sonra" is a daypart, never an "after <hour>" constraint.
    const constraintView = lower.replace(/(?:öğleden|ogleden)\s+(?:sonra|önce|once)/giu, (m) => " ".repeat(m.length));

    // Constraint windows: "anytime after 9 AM", "after 14:00", "before 11"
    // Must not be collapsed to an exact clock time without preserving the constraint.
    const afterMatch =
      constraintView.match(/\b(?:anytime\s+)?(?:after|sonra)\s*(?:saat\s*)?([01]?\d|2[0-3])(?::([0-5]\d))?\s*(a\.?m\.?|p\.?m\.?)?\b/i) ||
      constraintView.match(/\b([01]?\d|2[0-3])(?::([0-5]\d))?\s*(a\.?m\.?|p\.?m\.?)?\s*(?:(?:'|;|,)?\s*)?(?:sonra|dan sonra|den sonra)\b/i);
    if (afterMatch) {
      let h = parseInt(afterMatch[1], 10);
      const m = afterMatch[2] || "00";
      const ampm = afterMatch[3]?.replace(/\./g, "").toLowerCase();
      const clockAmbiguous = isAmbiguousHour(afterMatch[1], h, ampm);
      if (ampm === "pm" && h < 12) h += 12;
      if (ampm === "am" && h === 12) h = 0;
      return { time: hhmm(h, m), rawText: afterMatch[0], timePreference: "after", clockAmbiguous };
    }

    const beforeMatch =
      constraintView.match(/\b(?:anytime\s+)?(?:before|önce|once)\s*(?:saat\s*)?([01]?\d|2[0-3])(?::([0-5]\d))?\s*(a\.?m\.?|p\.?m\.?)?\b/i);
    if (beforeMatch) {
      let h = parseInt(beforeMatch[1], 10);
      const m = beforeMatch[2] || "00";
      const ampm = beforeMatch[3]?.replace(/\./g, "").toLowerCase();
      const clockAmbiguous = isAmbiguousHour(beforeMatch[1], h, ampm);
      if (ampm === "pm" && h < 12) h += 12;
      if (ampm === "am" && h === 12) h = 0;
      return { time: hhmm(h, m), rawText: beforeMatch[0], timePreference: "before", clockAmbiguous };
    }

    // Exact clock time: "14:00", "14.30", "09:15", "9:00", "2:00 PM", "14:00'te"
    const exactMatch = raw.match(/\b([01]?\d|2[0-3])[:.]([0-5]\d)(?:\s*(am|pm))?\b/i);
    if (exactMatch) {
      let h = parseInt(exactMatch[1], 10);
      const m = exactMatch[2];
      const ampm = exactMatch[3]?.toLowerCase();
      const clockAmbiguous = isAmbiguousHour(exactMatch[1], h, ampm) && !SlotExtractor.hasDaypart(lower);
      if (ampm === "pm" && h < 12) h += 12;
      if (ampm === "am" && h === 12) h = 0;
      return { time: hhmm(h, m), rawText: exactMatch[0], timePreference: "specific", clockAmbiguous };
    }

    // Comma decimal (TR): "11,00", "11,30 sabah" — must beat fuzzy "sabah"→10:00
    const commaMatch = raw.match(/\b([01]?\d|2[0-3]),([0-5]\d)\b/);
    if (commaMatch) {
      const h = parseInt(commaMatch[1], 10);
      const m = commaMatch[2];
      const clockAmbiguous = isAmbiguousHour(commaMatch[1], h) && !SlotExtractor.hasDaypart(lower);
      return { time: hhmm(h, m), rawText: commaMatch[0], timePreference: "specific", clockAmbiguous };
    }

    // Hour + meridiem without minutes: "12pm", "12 pm", "9am", "9 a.m."
    // Same 12-hour rules as ClinicWorkingHoursResolver.normalizeTime.
    const ampmBareMatch = raw.match(/\b(1[0-2]|0?[1-9])\s*(a\.?m\.?|p\.?m\.?)\b/i);
    if (ampmBareMatch) {
      let h = parseInt(ampmBareMatch[1], 10);
      const meridiem = ampmBareMatch[2].replace(/\./g, "").toLowerCase();
      if (meridiem === "pm" && h < 12) h += 12;
      if (meridiem === "am" && h === 12) h = 0;
      return { time: hhmm(h, 0), rawText: ampmBareMatch[0], timePreference: "specific" };
    }

    // Daypart + hour ("öğleden sonra 2", "akşam 7", "sabah 11"): the daypart fixes the half of the day.
    // Numeric hour always wins over fuzzy period defaults (e.g. sabah→10:00).
    const daypartHour = SlotExtractor.parseDaypartHour(lower);
    if (daypartHour) return daypartHour;

    // Exact hour: "saat 14", "saat 2'de", "at 2 PM", "at 14:00", "12 o'clock"
    const hourMatch = lower.match(/\bsaat\s*([01]?\d|2[0-3])(?:\s*(?:de|da|te|ta|civarı))?\b/i) ||
      lower.match(/\bat\s*([01]?\d|2[0-3])\s*(am|pm)?\b/i) ||
      lower.match(/\b(1[0-2]|0?[1-9])\s*o['’]?clock\b/i);
    if (hourMatch) {
      let h = parseInt(hourMatch[1], 10);
      const pm = hourMatch[2]?.toLowerCase() === "pm";
      const clockAmbiguous = isAmbiguousHour(hourMatch[1], h, pm ? "pm" : undefined);
      if (pm && h < 12) h += 12;
      return { time: hhmm(h, 0), rawText: hourMatch[0], timePreference: "specific", clockAmbiguous };
    }

    // Bare hour: "11", "14'te", "2'de"
    const bareHourOnly = lower.trim().match(/^([01]?\d|2[0-3])(?:['’]?(?:de|da|te|ta))?$/);
    if (bareHourOnly) {
      const h = parseInt(bareHourOnly[1], 10);
      return {
        time: hhmm(h, 0),
        rawText: bareHourOnly[0],
        timePreference: "specific",
        clockAmbiguous: isAmbiguousHour(bareHourOnly[1], h),
      };
    }

    // Fuzzy Time: only when no explicit hour was present
    if (hasWord(lower, "öğleden sonra|ogleden sonra|afternoon")) {
      return { time: "14:00", rawText: "öğleden sonra", timePreference: "afternoon" };
    }
    if (hasWord(lower, "sabah|sabahları|sabahlari|öğleden önce|ogleden once|morning")) {
      return { time: "10:00", rawText: "sabah", timePreference: "morning" };
    }
    if (hasWord(lower, "öğle|ogle|öğlen|oglen|noon|midday")) {
      return { time: "12:00", rawText: "öğlen", timePreference: "afternoon" };
    }
    if (hasWord(lower, "akşam|aksam|akşamüstü|aksamustu|evening")) {
      return { time: "17:00", rawText: "akşam", timePreference: "evening" };
    }

    return null;
  }

  private static hasDaypart(lower: string): boolean {
    return hasWord(
      lower,
      "sabah|sabahları|sabahlari|öğleden sonra|ogleden sonra|öğleden önce|ogleden once|öğle|ogle|öğlen|oglen|akşam|aksam|akşamüstü|aksamustu|gece|morning|afternoon|evening|night|noon"
    );
  }

  private static parseDaypartHour(lower: string): ParsedTimeResult | null {
    const periods: Array<{ words: string; kind: "am" | "pm" | "noon" | "night" }> = [
      { words: "öğleden sonra|ogleden sonra|afternoon", kind: "pm" },
      { words: "öğleden önce|ogleden once|sabah|sabahları|sabahlari|morning", kind: "am" },
      { words: "akşamüstü|aksamustu|akşam|aksam|evening", kind: "pm" },
      { words: "öğlen|oglen|öğle|ogle|noon", kind: "noon" },
      { words: "gece|night", kind: "night" },
    ];
    for (const period of periods) {
      const adjacent =
        lower.match(new RegExp(`(?<![\\p{L}\\p{N}])(?:${period.words})\\s+(?:saat\\s*)?(\\d{1,2})(?![\\d:.,])`, "iu")) ||
        lower.match(new RegExp(`(?<![\\p{L}\\p{N}:.,])(\\d{1,2})(?:['’]?(?:de|da|te|ta))?\\s+(?:${period.words})(?![\\p{L}\\p{N}])`, "iu"));
      if (!adjacent) continue;
      let h = parseInt(adjacent[1], 10);
      if (h > 23) continue;
      if (period.kind === "pm" && h >= 1 && h <= 11) h += 12;
      if (period.kind === "noon" && h >= 1 && h <= 6) h += 12;
      if (period.kind === "night") {
        if (h >= 8 && h <= 11) h += 12;
        if (h === 12) h = 0;
      }
      return { time: `${String(h).padStart(2, "0")}:00`, rawText: adjacent[0], timePreference: "specific" };
    }
    return null;
  }

  /**
   * Parse Information Type (price, duration, recovery, suitability, process, etc.)
   */
  public static parseInformationType(lower: string): InformationType | undefined {
    // 1. Price
    if (/\b(fiyat|fiyati|fiyatı|fiyatlar|ücret|ucret|ücreti|kaç tl|kac tl|kaç para|kac para|kaç euro|ne kadar|fiyat bilgisi|ücretli mi|ucretli mi|price|pricing|cost|how much|fee|charge|expensive|quote|teklif)\b/i.test(lower)) {
      return "price";
    }
    // 2. Duration
    if (/\b(kaç gün|kac gun|kaç saat|kac saat|ne kadar sürer|ne kadar surer|kaç seans|kac seans|how long|how many days|duration|time take|how much time)\b/i.test(lower)) {
      return "duration";
    }
    // 3. Recovery
    if (/\b(iyileşme|iyilesme|iyileşme süreci|ağrı olur mu|agri olur mu|şişlik|sislik|morluk|after surgery|recovery|healing|side effects|pain after|downtime)\b/i.test(lower)) {
      return "recovery";
    }
    // 4. Suitability / Candidacy
    if (/\b(uygun muyum|kimlere yapılır|kimlere yapilir|kimler yaptırabilir|yaş sınırı|yas siniri|am i suitable|who is suitable|candidacy|contraindications|can i have|can i get)\b/i.test(lower)) {
      return "suitability";
    }
    // 5. Process / Procedure steps
    if (/\b(nasıl yapılır|nasil yapilir|aşamaları|asamalari|işlem sırası|islem sirasi|prosedür|prosedur|how is it done|process|procedure|steps|what happens)\b/i.test(lower)) {
      return "process";
    }
    // 6. Material / Brand
    if (/\b(hangi malzeme|hangi marka|marka|markalar|malzeme|kalite|material|brand|quality|is it safe)\b/i.test(lower)) {
      return "material";
    }
    // 7. Warranty / Guarantee
    if (/\b(garanti|garantisi|ömür|omur|kaç yıl garanti|kac yil garanti|warranty|guarantee|lifetime|how long lasts)\b/i.test(lower)) {
      return "warranty";
    }
    // 8. Availability
    if (/\b(ne zaman gelebilirim|müsait|musait|hangi günler|hangi gunler|açık mı|acik mi|available|when can i come|open on)\b/i.test(lower)) {
      return "availability";
    }
    // 9. Location
    if (/\b(nerede|neredesiniz|adres|konum|harita|ulaşım|ulasim|where|location|address|how to get)\b/i.test(lower)) {
      return "location";
    }
    // 10. Opening hours
    if (/\b(çalışma saatleri|calisma saatleri|kaçta açılıyor|kaçta kapanıyor|mesai|opening hours|working hours)\b/i.test(lower)) {
      return "opening_hours";
    }
    return undefined;
  }

  /**
   * Parse Contact Target
   */
  public static parseContactTarget(lower: string): ContactTarget | undefined {
    if (/\b(whatsapp|wp|whats app)\b/i.test(lower)) {
      return "whatsapp";
    }
    if (/\b(telefon|numara|arama|arayın|arayin|call me|phone number|call you|phone)\b/i.test(lower)) {
      return "phone";
    }
    if (/\b(doktor|doktorla|hekim|hekimle|doctor|dentist|physician)\b/i.test(lower)) {
      return "doctor";
    }
    if (/\b(canlı destek|canli destek|müşteri temsilcisi|yetkili|temsilci|human agent|live support|representative|talk to human|real person)\b/i.test(lower)) {
      return "human_agent";
    }
    if (/\b(ekip|ekiple|klinik ekibi|talk to your team|speak to someone|speak to your team|contact the clinic|reach you|reach the clinic|talk to a representative)\b/i.test(lower)) {
      return "clinic_team";
    }
    return undefined;
  }

  /**
   * Parse Currency
   */
  public static parseCurrency(raw: string, lower: string): string | undefined {
    if (/\b(eur|euro|€)\b/i.test(lower) || raw.includes("€")) return "EUR";
    if (/\b(usd|dollar|dolar|\$)\b/i.test(lower) || raw.includes("$")) return "USD";
    if (/\b(gbp|pound|sterlin|£)\b/i.test(lower) || raw.includes("£")) return "GBP";
    if (/\b(try|tl|lira|₺)\b/i.test(lower) || raw.includes("₺")) return "TRY";
    return undefined;
  }

  /**
   * Parse date in multiple formats (numeric, relative, full text Turkish/English).
   * Yearless month/day uses canonical next-future-occurrence resolution in clinic TZ.
   */
  public static parseDate(
    raw: string,
    lower: string,
    timeZone: string = "Europe/Istanbul",
    now: Date = new Date(),
    rawTimeText?: string | null
  ): ParsedAppointmentDateResult | null {
    const finalizeComplete = (
      isoDate: string,
      rawText: string,
      yearExplicit: boolean
    ): ParsedAppointmentDateResult => {
      const weekdayInfo = AppointmentDateValidator.getCanonicalWeekday({ isoDate, timeZone });
      return {
        status: "complete",
        isoDate,
        rawText,
        weekday: weekdayInfo.weekdayTr,
        yearExplicit,
      };
    };

    const fromCivil = (
      month: number,
      day: number | null,
      year: number | null,
      yearExplicit: boolean,
      rawText: string
    ): ParsedAppointmentDateResult => {
      const resolved = canonicalResolveAppointmentDate({
        month,
        day,
        year,
        yearExplicit,
        clinicTimeZone: timeZone,
        now,
      });
      if (resolved.status === "complete") {
        return finalizeComplete(resolved.isoDate, rawText, resolved.yearExplicit);
      }
      if (resolved.status === "partial_month") {
        return { status: "partial_month", pending: resolved.pending, rawText };
      }
      return { status: "invalid_calendar", rawText };
    };

    // Relative dates: "öbür gün" / "yarından sonra" / "day after tomorrow" (before "yarın")
    if (hasWord(lower, "öbür gün|öbürgün|obur gun|oburgun|yarından sonra|yarindan sonra|day after tomorrow")) {
      const iso = clinicLocalDayAfterTomorrowIso(timeZone, now);
      return finalizeComplete(iso, raw, false);
    }

    // Relative dates: "yarın" / "tomorrow"
    if (hasWord(lower, "yarın|yarin|yarına|yarina|yarında|yarinda|tomorrow")) {
      const iso = clinicLocalTomorrowIso(timeZone, now);
      return finalizeComplete(iso, raw, false);
    }

    // Relative dates: "bugün" / "today"
    if (hasWord(lower, "bugün|bugun|bugüne|bugune|today")) {
      const iso = clinicLocalTodayIso(timeZone, now);
      return finalizeComplete(iso, raw, false);
    }

    // Day of the current month: "ayın 12'si", "ayın on ikisi" (digit view). A day that has
    // already passed this month is ambiguous (this month vs next) and is never guessed.
    const dayOfMonth = lower.match(
      /(?<![\p{L}\p{N}])ay[ıi]n\s+(\d{1,2})(?:['’]?(?:si|sı|su|sü|i|ı|u|ü|inde|ında|unda|ünde|sinde|sında|sunda|sünde|nde|nda))?(?![\p{L}\p{N}])/iu
    );
    if (dayOfMonth) {
      const day = parseInt(dayOfMonth[1], 10);
      const [y, m, d] = clinicLocalTodayIso(timeZone, now).split("-").map((n) => parseInt(n, 10));
      const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
      if (day < 1 || day > daysInMonth) return { status: "invalid_calendar", rawText: dayOfMonth[0] };
      if (day < d) return { status: "ambiguous", rawText: dayOfMonth[0], reason: "DATE_DAY_OF_MONTH_PASSED" };
      const iso = `${y}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      return finalizeComplete(iso, dayOfMonth[0], false);
    }

    // 1. Regex for D/M/YYYY or DD.MM.YYYY or DD-MM-YYYY (explicit year)
    const dmyFullMatch = raw.match(/\b(\d{1,2})[\.\/\-](\d{1,2})[\.\/\-](\d{4})\b/);
    if (dmyFullMatch) {
      const day = parseInt(dmyFullMatch[1], 10);
      const month = parseInt(dmyFullMatch[2], 10);
      const year = parseInt(dmyFullMatch[3], 10);
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        return fromCivil(month, day, year, true, dmyFullMatch[0]);
      }
    }

    // 2. Regex for D/M (e.g. 1/8, 01.08) without year → next future occurrence
    const dmyShortMatch = raw.match(/\b(\d{1,2})[\.\/\-](\d{1,2})\b/);
    if (dmyShortMatch) {
      const day = parseInt(dmyShortMatch[1], 10);
      const month = parseInt(dmyShortMatch[2], 10);
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        return fromCivil(month, day, null, false, dmyShortMatch[0]);
      }
    }

    // 3. Turkish text dates: "1 Ağustos", "1 Ağustos 2026", "Ağustos 1"
    for (const [mName, mNum] of Object.entries(MONTHS_TR)) {
      const regex1 = new RegExp(`\\b(\\d{1,2})\\s+${mName}(?:\\s+(\\d{4}))?\\b`, "i");
      const match1 = lower.match(regex1);
      if (match1) {
        const day = parseInt(match1[1], 10);
        const yearExplicit = Boolean(match1[2]);
        const year = yearExplicit ? parseInt(match1[2], 10) : null;
        return fromCivil(mNum, day, year, yearExplicit, match1[0]);
      }

      const regex2 = new RegExp(`\\b${mName}\\s+(\\d{1,2})(?:\\s+(\\d{4}))?\\b`, "i");
      const match2 = lower.match(regex2);
      if (match2) {
        const day = parseInt(match2[1], 10);
        const yearExplicit = Boolean(match2[2]);
        const year = yearExplicit ? parseInt(match2[2], 10) : null;
        return fromCivil(mNum, day, year, yearExplicit, match2[0]);
      }
    }

    // 4. English text dates: "August 3rd", "August 3", "3rd of August", "3 August 2026"
    for (const [mName, mNum] of Object.entries(MONTHS_EN)) {
      const regexEn1 = new RegExp(`\\b${mName}\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+(\\d{4}))?\\b`, "i");
      const matchEn1 = lower.match(regexEn1);
      if (matchEn1) {
        const day = parseInt(matchEn1[1], 10);
        const yearExplicit = Boolean(matchEn1[2]);
        const year = yearExplicit ? parseInt(matchEn1[2], 10) : null;
        return fromCivil(mNum, day, year, yearExplicit, matchEn1[0]);
      }

      const regexEn2 = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${mName}(?:\\s+(\\d{4}))?\\b`, "i");
      const matchEn2 = lower.match(regexEn2);
      if (matchEn2) {
        const day = parseInt(matchEn2[1], 10);
        const yearExplicit = Boolean(matchEn2[2]);
        const year = yearExplicit ? parseInt(matchEn2[2], 10) : null;
        return fromCivil(mNum, day, year, yearExplicit, matchEn2[0]);
      }
    }

    // 5. Month-only (optional "next" / "gelecek" / "önümüzdeki") — no fabricated day
    // Use Turkish-safe edges: JS \\b is not Unicode-aware for çğıöşü.
    const monthEdge = (name: string) =>
      new RegExp(
        `(?:^|[^a-z0-9çğıöşü])((?:(?:next|gelecek|önümüzdeki|onumuzdeki)\\s+)?${name})(?:$|[^a-z0-9çğıöşü])`,
        "i"
      );
    const compactMonth = lower.replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
    for (const [mName, mNum] of Object.entries({ ...MONTHS_TR, ...MONTHS_EN })) {
      const m = ` ${lower} `.match(monthEdge(mName));
      if (!m) continue;
      const matched = (m[1] || "").trim();
      const around = lower.replace(matched.toLowerCase(), " ");
      if (/\d/.test(around)) continue;
      const nextish = /^(?:next|gelecek|önümüzdeki|onumuzdeki)\s+\S+$/i.test(compactMonth);
      const alone =
        compactMonth === mName ||
        nextish ||
        compactMonth.split(" ").length <= 3;
      if (!alone && !nextish) continue;
      return fromCivil(mNum, null, null, false, matched);
    }

    // 6. Weekday-only or relative weekday ("Saturday", "next Monday")
    const weekdayRes = resolveWeekdayFromMessage({
      raw,
      lower,
      timeZone,
      now,
      rawTimeText: rawTimeText || null,
    });
    if (weekdayRes) {
      return finalizeComplete(weekdayRes.isoDate, weekdayRes.rawText, false);
    }

    return null;
  }

  /**
   * Parse Visit Type (first_visit vs control / follow-up)
   */
  public static parseVisitType(lower: string): VisitType | null {
    if (
      /\b(ilk gelişimiz|ilk gelisimiz|ilk defa geliyorum|ilk kez geliyorum|yeni hastayım|yeni hastayim|ilk muayene|first visit|first time|new patient)\b/i.test(
        lower
      )
    ) {
      return "first_visit";
    }

    if (
      /\b(kontrol|kontrole|kontrol randevusu|takip|muayene kontrolü|follow[- ]?up|check[- ]?up|control visit)\b/i.test(
        lower
      )
    ) {
      return "control";
    }

    return null;
  }

  /**
   * Parse email address with sanitization
   */
  public static parseEmail(raw: string): string | null {
    if (!raw) return null;
    const sanitized = raw.replace(/^[\s,.;:<>]+|[\s,.;:<>]+$/g, "").trim();
    const despaced = sanitized.replace(/\s*@\s*/g, "@").replace(/\s*\.\s*/g, ".");
    const emailMatch = despaced.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
    return emailMatch ? emailMatch[0].toLowerCase() : null;
  }

  /**
   * Parse and normalize phone number (Turkish and international).
   * Compatibility wrapper over `parsePhoneSlot`: ambiguous spoken groupings return null.
   */
  public static parsePhone(raw: string): string | null {
    if (!raw) return null;
    const result = parsePhoneSlot(toSlotInput(raw));
    return result.status === "filled" ? result.value : null;
  }

  /**
   * Parse Name (e.g. "Adım Ahmet Yılmaz", "Ahmet Yılmaz", or when expectedSlot is fullName).
   * Compatibility wrapper over `parseFullNameSlot`. An explicitly introduced name is always
   * trusted; a bare phrase only when `allowBareName` is not false.
   */
  public static parseName(
    raw: string,
    _lower: string = raw.toLowerCase(),
    _existingSlots: Partial<ConversationSlots> = {},
    _expectedSlot?: string,
    options: { allowBareName?: boolean } = {}
  ): { fullName: string; firstName: string; lastName: string } | null {
    const result = parseFullNameSlot(toSlotInput(raw), { allowBare: options.allowBareName !== false });
    return result.status === "filled" ? result.value : null;
  }

  /**
   * Parse patient age (e.g. "35 yaşındayım", "yaşım 28", "age: 42", "30 years old", or standalone number)
   */
  public static parseAge(raw: string, lower: string, expectedSlot?: string): number | null {
    // Pattern 1: "35 yaşındayım", "35 yasindayim", "yaşım 35", "yasim 35", "35 yaş", "35 yas"
    const trMatch = lower.match(/(?:yaşım|yasim|yaşında|yasinda|yaşındayım|yasindayim|yaş|yas)\s*[:=]?\s*(\d{1,3})/i) ||
      lower.match(/(\d{1,3})\s*(?:yaşındayım|yasindayim|yaşında|yasinda|yaş|yas)/i);
    if (trMatch) {
      const val = parseInt(trMatch[1], 10);
      if (val >= 1 && val <= 115) return val;
    }

    // Pattern 2: "35 years old", "age 35", "age: 35", "35 y/o"
    const enMatch = lower.match(/(?:age|aged)\s*[:=]?\s*(\d{1,3})/i) ||
      lower.match(/(\d{1,3})\s*(?:years\s*old|yo|y\/o)/i);
    if (enMatch) {
      const val = parseInt(enMatch[1], 10);
      if (val >= 1 && val <= 115) return val;
    }

    // Pattern 3: Standalone number or number token in multi-field string
    const tokens = raw.split(/[\s\-–—,;\/]+/);
    for (const tok of tokens) {
      const cleanTok = tok.trim().replace(/^[^\d]+|[^\d]+$/g, "");
      if (/^\d{1,3}$/.test(cleanTok)) {
        const val = parseInt(cleanTok, 10);
        if (val >= 1 && val <= 115) return val;
      }
    }

    return null;
  }

  /**
   * Parse patient gender ("kadın" | "erkek" | "belirtmek istemiyorum" | "female" | "male")
   */
  public static parseGender(lower: string, expectedSlot?: string): string | null {
    if (/\b(kadın|kadin|bayan|female|woman|kadınım|kadinim|vrouw|vrouwelijk|kvinna|kvinnlig|weiblich|frau)\b/i.test(lower) || /\b(kadın|kadin|female)\b/i.test(lower)) {
      return "female";
    }
    if (/\b(erkek|bay|male|man|erkeğim|erkeim|erkeğım|manlijk|manlig|männlich|mann)\b/i.test(lower) || /\b(erkek|male)\b/i.test(lower)) {
      return "male";
    }
    if (/\b(belirtmek istemiyorum|fark etmez|prefer not to say|other|unspecified)\b/i.test(lower)) {
      return "Belirtmek istemiyorum";
    }
    return null;
  }

  /**
   * Parse patient country of residence.
   * Uses Turkish-safe normalization so "İspanya".toLowerCase() (i + combining dot)
   * still matches "ispanya". Common residence cities map to their country when
   * patients answer with a city (e.g. Madrid → İspanya).
   */
  public static parseCountry(
    lower: string,
    expectedSlot?: string,
    raw?: string
  ): string | null {
    const countriesTr: Record<string, string> = {
      türkiye: "Türkiye",
      turkiye: "Türkiye",
      turkey: "Türkiye",
      almanya: "Almanya",
      germany: "Almanya",
      deutschland: "Almanya",
      berlin: "Almanya",
      munich: "Almanya",
      munih: "Almanya",
      hamburg: "Almanya",
      ingiltere: "İngiltere",
      "birleşik krallık": "İngiltere",
      "birlesik krallik": "İngiltere",
      uk: "İngiltere",
      "united kingdom": "İngiltere",
      britain: "İngiltere",
      london: "İngiltere",
      hollanda: "Hollanda",
      netherlands: "Hollanda",
      nederland: "Hollanda",
      amsterdam: "Hollanda",
      sverige: "İsveç",
      zweden: "İsveç",
      sweden: "İsveç",
      fransa: "Fransa",
      france: "Fransa",
      paris: "Fransa",
      belçika: "Belçika",
      belcika: "Belçika",
      belgium: "Belçika",
      isviçre: "İsviçre",
      isvicre: "İsviçre",
      switzerland: "İsviçre",
      avusturya: "Avusturya",
      austria: "Avusturya",
      ispanya: "İspanya",
      spain: "İspanya",
      espana: "İspanya",
      españa: "İspanya",
      madrid: "İspanya",
      barcelona: "İspanya",
      valencia: "İspanya",
      sevilla: "İspanya",
      italya: "İtalya",
      italy: "İtalya",
      roma: "İtalya",
      portugal: "Portekiz",
      portekiz: "Portekiz",
      lisbon: "Portekiz",
      lizbon: "Portekiz",
      yunanistan: "Yunanistan",
      greece: "Yunanistan",
      polonya: "Polonya",
      poland: "Polonya",
      rusya: "Rusya",
      russia: "Rusya",
      azerbaycan: "Azerbaycan",
      azerbaijan: "Azerbaycan",
      amerika: "ABD",
      usa: "ABD",
      "united states": "ABD",
      abd: "ABD",
      kanada: "Kanada",
      canada: "Kanada",
      isveç: "İsveç",
      isvec: "İsveç",
      norveç: "Norveç",
      norvec: "Norveç",
      norway: "Norveç",
      danimarka: "Danimarka",
      denmark: "Danimarka",
      irak: "Irak",
      iraq: "Irak",
      iran: "İran",
      "suudi arabistan": "Suudi Arabistan",
      "saudi arabia": "Suudi Arabistan",
      dubai: "BAE",
      bae: "BAE",
      uae: "BAE",
    };

    const haystack = SlotExtractor.normalizeForKeywordMatch(lower);
    const sortedKeys = Object.keys(countriesTr).sort((a, b) => b.length - a.length);
    for (const key of sortedKeys) {
      const nk = SlotExtractor.normalizeForKeywordMatch(key).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      // Avoid \\b — it breaks on Turkish letters after normalize. Use non-letter edges.
      const regex = new RegExp(`(?:^|[^a-z0-9çğıöşü])${nk}(?:$|[^a-z0-9çğıöşü])`, "i");
      if (regex.test(` ${haystack} `)) {
        return countriesTr[key];
      }
    }

    if (expectedSlot === "patientCountry" || expectedSlot === "country") {
      const source = SlotExtractor.normalizeForKeywordMatch(raw || lower);
      const parts = source
        .split(/[,;|/]+/)
        .map((p) => p.trim())
        .filter(Boolean);
      let candidate = parts.length > 1 ? parts[parts.length - 1] : source.trim();
      candidate = candidate
        .replace(/[a-z0-9._%+-]+@[a-z0-9.-]+/gi, "")
        .replace(/\+?\d[\d\s().-]{5,}\d/g, "")
        .replace(/\s+/g, " ")
        .trim();
      if (
        candidate.length >= 2 &&
        candidate.length <= 40 &&
        /^[a-zA-ZçğıöşüÇĞİÖŞÜñÑ\s'-]+$/u.test(candidate)
      ) {
        return candidate
          .split(/\s+/)
          .map((w) => w.charAt(0).toLocaleUpperCase("tr-TR") + w.slice(1))
          .join(" ");
      }
    }

    return null;
  }

  /**
   * Parse travel date preference or fuzzy timeframe.
   * Uses Turkish-safe edges (not \\b) so "önümüzdeki ay" / "şubat" match.
   */
  public static parseTravelDate(
    raw: string,
    lower: string,
    expectedSlot?: string
  ): string | null {
    const haystack = SlotExtractor.normalizeForKeywordMatch(lower);
    const edge = (inner: string) =>
      new RegExp(`(?:^|[^a-z0-9çğıöşü])(${inner})(?:$|[^a-z0-9çğıöşü])`, "i");

    // 1. Specific date range or date format (before fuzzy month-only matches)
    const rangeMatch = raw.match(
      /\d{1,2}(?:\s*[-–—]\s*|\s+ila\s+|\s+to\s+)\d{1,2}\s+[a-zA-ZçğıöşüÇĞİÖŞÜ]+/i
    );
    if (rangeMatch) {
      return rangeMatch[0].trim();
    }

    const dayMonthMatch = raw.match(
      /\d{1,2}\s+[a-zA-ZçğıöşüÇĞİÖŞÜ]+(?:\s+\d{4})?/i
    );
    if (
      dayMonthMatch &&
      /(ocak|şubat|subat|mart|nisan|mayıs|mayis|haziran|temmuz|ağustos|agustos|eylül|eylul|ekim|kasım|kasim|aralık|aralik|january|february|march|april|may|june|july|august|september|october|november|december)/i.test(
        dayMonthMatch[0]
      )
    ) {
      return dayMonthMatch[0].trim();
    }

    // 2. Fuzzy period expressions (approximate answers are first-class)
    const fuzzyPatterns: Array<{ re: RegExp; label?: string }> = [
      { re: edge("önümüzdeki ay|onumuzdeki ay|gelecek ay|next month|volgende maand|nästa månad|nasta manad|nächsten monat|nachsten monat") },
      { re: edge("önümüzdeki hafta|onumuzdeki hafta|haftaya|gelecek hafta|next week|volgende week|nästa vecka|nasta vecka|nächste woche|nachste woche") },
      { re: edge("bu ay|bu ay içinde|bu ay icinde|this month|deze maand|den här månaden|diesen monat") },
      { re: edge("yazın|yazin|in summer|bu yaz|this summer|deze zomer|i sommar|diesen sommer") },
      { re: edge("sonbaharda|in autumn|in fall") },
      { re: edge("kışın|kisin|in winter|bu kış|bu kis") },
      {
        re: edge(
          "en kısa sürede|en kisa surede|en kısa zamanda|en kisa zamanda|mümkün olan en kısa zamanda|mumkun olan en kisa zamanda|asap|as soon as possible"
        ),
      },
      { re: edge("yakında|yakinda|yakın zamanda|yakin zamanda|soon|in the near future"), label: "yakında" },
      { re: edge("esnek|henüz belli değil|henuz belli degil|flexible|not sure yet|tbd"), label: "esnek" },
      {
        re: edge(
          "\\d{1,2}\\s*-\\s*\\d{1,2}\\s*hafta(?:\\s*içinde|\\s*icinde)?|\\d{1,2}\\s*hafta(?:\\s*içinde|\\s*icinde)?|in\\s*\\d{1,2}\\s*-\\s*\\d{1,2}\\s*weeks?|in\\s*\\d{1,2}\\s*weeks?"
        ),
      },
      {
        re: edge(
          "(?:ocak|şubat|subat|mart|nisan|mayıs|mayis|haziran|temmuz|ağustos|agustos|eylül|eylul|ekim|kasım|kasim|aralık|aralik)(?:\\s+(?:başı|basi|ortası|ortasi|sonu|gibi))?"
        ),
      },
      {
        re: edge(
          "(?:january|february|march|april|may|june|july|august|september|october|november|december)(?:\\s+(?:early|mid|late|end))?"
        ),
      },
    ];

    for (const { re, label } of fuzzyPatterns) {
      const match = ` ${haystack} `.match(re);
      if (match) {
        return (label || match[1] || match[0]).trim();
      }
    }

    // 3. Freeform when travel is the expected answer (patients rarely give exact dates)
    if (
      expectedSlot === "travelDate" ||
      expectedSlot === "travelDateText" ||
      expectedSlot === "preferredDate"
    ) {
      const clean = SlotExtractor.normalizeForKeywordMatch(raw || lower)
        .replace(/[a-z0-9._%+-]+@[a-z0-9.-]+/gi, "")
        .replace(/\+?\d[\d\s().-]{5,}\d/g, "")
        .trim();
      if (clean.length >= 2 && clean.length <= 80) {
        return clean;
      }
    }

    return null;
  }

  /**
   * Parse KVKK / Privacy consent acceptance
   */
  public static isKvkkConsent(lower: string): boolean {
    return /\b(kvkk|aydınlatma metnini okudum|onaylıyorum|kabul ediyorum|açık rıza|acik riza|i accept the privacy|accept terms|consent given)\b/i.test(
      lower
    );
  }
}
