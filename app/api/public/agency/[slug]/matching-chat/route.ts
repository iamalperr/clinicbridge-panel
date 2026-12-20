import { saveConversationStateAsync } from "@/lib/services/conversationHelper";
import { NextResponse } from "next/server";
import { trackableAIRequest } from "@/lib/services/aiGateway";
import { getAdminDb } from "@/lib/firebase-admin";
import { getCached, setCached } from "@/lib/services/agencyCache";
import { resolveEffectiveAITemperature } from "@/lib/ai/temperaturePolicy";
import {
  IntentRouter,
  SlotExtractor,
  ConversationFeatureFlags,
  ConversationLogger,
  looksLikeRequestPhrase,
  isPlausiblePatientFullName,
  formatEmergencyResponse
} from "@/lib/conversation";
import {
  getCuratedClinicsForFeelinHealthy,
  evaluateFeelinHealthyIntake,
  getGroupIntakePrompt,
  getUnsupportedLocationPrompt,
  calculateAdditionalCountAndConversion,
  resolveCityAndSide,
  resolveIstanbulSideFromText,
  getIstanbulSideClarificationCard,
  decideFeelinHealthyLocationNextStep,
  getCitySelectionCard,
  getCityDisplayName,
  getTreatmentClarificationPrompt,
  isReadyForClinicMatching,
  isQuoteContactComplete,
  getClinicMatchingReadyReply,
  getEmptyMatchProcessReply,
  buildEmptyMatchCityEscalation,
  isLocationExpansionAffirmative,
  getSideGuidancePrompt,
  formatClinicCardLocation,
  FEELINHEALTHY_CONFIG,
  buildFeelinHealthyMatchingDiagnostics,
  logFeelinHealthyMatchingDiagnostics,
  normalizeTreatmentBranch,

  getAvailableCitiesForTreatment,
} from "@/lib/agency/feelinhealthyConfig";
import { clinicMatchingCategories, formatClinicMatchCategoryLabel, formatSubTreatmentLabel } from "@/lib/agency/treatmentTaxonomy";
import { resolveAgencyClinicLimit } from "@/lib/agency/agencyClinicLimit";
import {
  clinicCardScore,
  clinicSidePreferenceMismatch,
  sidePreferenceMismatchLabel,
} from "@/lib/agency/clinicLocationMatch";
import { guardMatchedPrices } from "@/lib/agency/priceDisplayGuard";
import { visibleClinicProfileUrl } from "@/lib/agency/profileLink";
import { isMedicalAdviceQuestion, medicalAdviceHandoffReply } from "@/lib/agency/medicalAdviceGuard";
import { readPartnerRefFromSearch } from "@/lib/agency/partnerRef";
import {
  agencyTurnLocale,
  persistAgencyConversationLanguage,
  readAgencyConversationLanguage,
  resolveAgencyConversationLocale,
} from "@/lib/agency/agencyConversationLocale";
import {
  resolveAgencyClinicRecommendations,
  type AgencyMatchingRule,
} from "@/lib/agency/agencyMatchingRules";
import {
  normalizeAgencySessionState,
  serializeAgencySessionState,
  sanitizeClientAgencyFieldProvenance,
  getAgencySessionId,
  getAgencyIstanbulSide,
  getAgencySelectedClinicIds,
  getAgencyPatientName,
  getAgencyTreatmentContext,
  getAgencyTravelDate,
  getAgencySelectedCity,
  updateAgencyFieldWithProvenanceNow,
  type AgencySessionState,
} from "@/lib/agency/agencySessionState";
import {
  getStructuredConsentData,
  validatePrivacyNoticeUrl
} from "@/lib/utils/privacyNotice";
import {
  compileAssistantPolicy,
  buildAuthoritativeSystemPrompt,
  logPolicyConflicts,
} from "@/lib/agency/assistantPolicy";
import {
  resolveAssistantRole,
  isExplicitReturnToNetworkDiscovery,
  exitToNetworkAdvisor,
  enterClinicCoordinator,
  getCoordinatorClinicId,
  buildPatientProfileSummary,
  buildClinicCoordinatorSystemPrompt,
  estimatePromptSize,
} from "@/lib/agency/assistantModes";
import {
  deriveFeelinHealthyState,
  resolveNextConversationAction,
  buildGateResponseFromAction,
  isHardGateAction,
  shouldAllowLlmAssistForIntakeGate,
  applyStructuredLocationAction,
  ensureTreatmentFromPending,
  mergeFeelinHealthySession,
  applyDetectedTreatmentUpdate,
} from "@/lib/agency/feelinhealthyConversationMachine";
import { recordTreatmentQuoteSuccess } from "@/lib/agency/treatmentQuoteCycle";
import {
  parseClinicCardAction,
  routeClinicCardAction,
  requestQuoteSuccessCopy,
  requestQuoteFailureCopy,
  resolveClinicFromPool,
  handleClinicSelectionPanelAction,
  isClinicSelectionPanelAction,
  claimPostQuoteMembershipMessage,
  isMembershipHowToIntent,
  getOnSiteMembershipGuidance,
} from "@/lib/agency/feelinhealthyClinicCardActions";
import {
  classifyAgencyConversationTurn,
  canInterruptHardGateForInformation,
  mapStageToConversationMode,
  buildAgencyWorkflowPausePlan,
  applyAgencyWorkflowPause,
  applyAgencyWorkflowResume,
  composeInterruptedAgencyReply,
  buildAgencyIntakeResumeCue,
  getQuoteFlowPreamble,
  getAppointmentFlowPreamble,
  markQuoteFlowExplained,
  markAppointmentFlowExplained,
  isAgencyInformationOnlyPreference,
  markIntakeInformationOnly,
  usesStructuredCardResumeCue,
  shouldDeferMatchingForInformation,
  shouldRouteAsPostQuoteAssistance,
  beginPostQuoteRematch,
  isAgencyExplicitMatchingChangeRequest,
  isAgencyQuoteCompletedSession,
} from "@/lib/agency/conversationOrchestration";
import { buildAgencyGroundedContext, getApprovedPricingFallback, resolveNamedConnectedClinic } from "@/lib/agency/agencyGroundedRetrieval";
import {
  buildVerifiedClinicFactReply,
  clinicHasExplicitSpecialization,
  clinicOffersTreatmentCategory,
  containsUnsupportedClinicMarketingClaim,
  detectClinicFactKind,
  isDoctorActivelyListed,
  resolveClinicNarrativeText,
  resolveDoctorDisplayName,
  resolveDoctorSpecialtyList,
  resolveVerifiedDoctorCount,
} from "@/lib/agency/clinicFactGrounding";
import {
  getIntakePausedForInformationCopy,
  composeExplainBeforeAskIntakePrompt,
  applyIntakeExplainSessionPatch,
} from "@/lib/agency/intakeExplainBeforeAsk";
import type { NextConversationAction } from "@/lib/agency/feelinhealthyConversationMachine";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

/* ═══════════════════════════════════════════════════════════════════════════
   TYPES
═══════════════════════════════════════════════════════════════════════════ */

interface MatchedPrice {
  subTreatmentName: string;
  priceMin: number;
  priceMax: number;
  currency: string;
  priceType: string;
  duration: string;
}

interface ClinicRecommendation {
  clinicId: string;
  clinicName: string;
  clinicSlug: string;
  clinicType: string;
  location: string;
  rating: number;
  reviews: number;
  matchScore: number;
  matchedPrices: MatchedPrice[];
  supportedLanguages: string[];
  reason: string;
  profilePath: string;
  accommodation: boolean;
  transfer: boolean;
  shortDescription: string;
  doctorMatch?: {
    hasRelevantDoctors: boolean;
    relevantDoctorCount: number;
    displayedDoctorCount: number;
    matchBasis: string;
    doctors: any[];
  };
}

/** @deprecated Prefer AgencySessionState from lib/agency/agencySessionState. */
type SessionContext = AgencySessionState;

/* ═══════════════════════════════════════════════════════════════════════════
   HELPERS
═══════════════════════════════════════════════════════════════════════════ */

/**
 * Resolves a doctor's display name across record shapes.
 *
 * `ClinicDoctor` stores the canonical value in `full_name`; `doctorName` is an
 * optional denormalised alias that migrated records may not carry. Reading only
 * the alias produced an undefined name in the clinic card payload.
 */
function resolveDoctorFullName(doctor: any): string {
  return resolveDoctorDisplayName(doctor);
}

/**
 * Hard-gate reply that may compose an LLM answer + soft resume cue for
 * interruptible intake gates. Consent / city / side cards stay authoritative.
 */
function buildComposedHardGatePayload(params: {
  nextAction: NextConversationAction;
  sessionContext: AgencySessionState;
  locale: string;
  answerText?: string | null;
  quotePreamble?: string | null;
  appointmentPreamble?: string | null;
}): {
  reply: string;
  type: string;
  sessionContext: AgencySessionState;
  showClinicCards: boolean;
  citySelectionCard?: any;
  sideClarificationCard?: any;
  stage: string;
} | null {
  const gate = buildGateResponseFromAction(params.nextAction, params.sessionContext);
  if (!gate) return null;

  let reply = gate.reply;
  const interruptible = canInterruptHardGateForInformation(params.nextAction);
  const answer = String(params.answerText || "").trim();
  const paused = params.sessionContext.workflowPaused === true;

  if (interruptible && answer) {
    // City/side gates keep their own card copy as the resume cue — intake resume
    // wording would replace the question the card is still asking.
    const resumeCue =
      paused && !usesStructuredCardResumeCue(params.nextAction)
        ? buildAgencyIntakeResumeCue({
            locale: params.locale,
            intakePrompt: gate.reply,
            sessionContext: params.sessionContext,
            informationOnly: params.sessionContext.intakeInformationOnly === true,
          })
        : gate.reply;
    reply = composeInterruptedAgencyReply({ answer, resumeCue });
  }

  const preamble = String(params.quotePreamble || params.appointmentPreamble || "").trim();
  if (preamble) {
    reply = `${preamble}\n\n${reply}`;
  }

  return {
    reply,
    type: gate.type,
    sessionContext: serializeAgencySessionState(gate.sessionContext),
    showClinicCards: gate.showClinicCards,
    citySelectionCard: gate.citySelectionCard,
    sideClarificationCard: gate.sideClarificationCard,
    stage: gate.stage,
  };
}

function buildClinicContext(clinics: any[], pricing: any[], knowledgeRecords: any[] = [], aiConfigs: any[] = [], agencyKnowledge: any[] = [], showPriceRange: boolean = true): string {
  const lines: string[] = [];
  
  if (agencyKnowledge.length > 0) {
    const agKb = agencyKnowledge.map(k => `[${k.knowledgeType.toUpperCase()}] ${k.title}:\n${k.content}`).join("\n\n");
    lines.push(`=== AGENCY DESTINATION & GENERAL KNOWLEDGE ===\n${agKb}\n(Note: This is general agency knowledge, NOT a specific clinic's capability. Do not assume all clinics provide these services unless stated in the clinic's section.)\n==============================================\n`);
  }

  for (const c of clinics) {
    const cPrices = pricing.filter((p: any) => p.clinicId === c.id);
    const priceStr = cPrices.length > 0
      ? cPrices.map((p: any) =>
        `  - ${p.subTreatmentName || p.treatmentName}: ${p.priceMin}${p.priceMin !== p.priceMax ? `–${p.priceMax}` : ""} ${p.currency || "EUR"}${p.duration ? ` (${p.duration})` : ""}`
      ).join("\n")
      : "  (Fiyat bilgisi tanımlı değil — fiyat uydurma. Hastadan gerekli bilgileri topla; net tutarın değerlendirme sonrası kişiselleştiğini belirt ve hızlı/memnuniyet odaklı dönüş sözü ver.)";

    const loc = c.location ? `${c.location.city || ""}, ${c.location.country || ""}`.replace(/^, |, $/g, "") : "";
    const langs = (c.supportedLanguages || []).join(", ");
    const specs = (c.subTreatments || c.treatments || []).join(", ");
    const overview = c.overview || c.shortDescription || "";

    const cKb = knowledgeRecords.filter(k => k.clinicId === c.id && k.isActive !== false);
    
    // Sort KB by priority (Yüksek > Normal > Düşük)
    const priorityWeight: Record<string, number> = { "Yüksek": 3, "Normal": 2, "Düşük": 1 };
    cKb.sort((a, b) => (priorityWeight[b.priority] || 2) - (priorityWeight[a.priority] || 2));

    const kbStr = cKb.length > 0 
      ? cKb.map(k => `  [${k.category}] ${k.title}:\n  ${k.content}`).join("\n\n")
      : "";

    const cAi = aiConfigs.find(a => a.clinicId === c.id) || {};
    const aiStr = `Assistant Name: ${cAi.assistantName || "AI Asistan"}
Tone: ${cAi.tone || "Professional"}
Pricing Behavior: ${cAi.pricingBehavior || "show_exact"}
Recommendation Behavior: ${cAi.recommendationBehavior || "direct_recommend"}
Lead Collection: ${cAi.leadCollectionMode || "moderate"}
Custom Rules: ${cAi.customSystemPrompt || "Yok"}`;

    lines.push(`CLINIC: ${c.clinicName} (ID: ${c.id})
Slug: ${c.clinicSlug || c.id}
Type: ${c.category || c.clinicType || ""}
Location: ${loc}
Languages: ${langs}
Rating: ${c.rating || "N/A"} (${c.reviewCount || 0} reviews)
Treatments: ${specs}
Accommodation: ${c.accommodation !== false ? "Yes" : "No"}
Transfer: ${c.transfer !== false ? "Yes" : "No"}
Overview: ${overview}

AI Configuration:
${aiStr}

Knowledge Base (AI Bilgi Havuzu):
${kbStr}

Pricing:
${showPriceRange ? priceStr : "  (Fiyat bilgisi gizlidir veya paylaşılmamalıdır)"}`);
  }
  return lines.join("\n\n---\n\n");
}

function scoreClinic(
  clinic: any,
  pricing: any[],
  intent: any
): { score: number; reason: string; matchedPrices: MatchedPrice[] } {
  let score = 0;
  const reasons: string[] = [];
  const lang = intent.language || "tr";

  const clinicText = [
    clinic.clinicName, clinic.category, clinic.clinicType,
    ...(clinic.subTreatments || []), ...(clinic.treatments || []),
  ].join(" ").toLowerCase();

  // Treatment match
  if (intent.treatmentCategory) {
    const catLower = intent.treatmentCategory.toLowerCase();
    if (clinicText.includes(catLower) || clinicText.includes("diş") && catLower.includes("diş")) {
      score += 40;
    }
  }

  // Sub-treatment match
  if (intent.subTreatment) {
    const subLower = intent.subTreatment.toLowerCase();
    if (clinicText.includes(subLower)) {
      score += 30;
      reasons.push(lang === "tr" ? `${intent.subTreatment} hizmeti sunuyor` : `Offers ${intent.subTreatment}`);
    }
  }

  // Location match
  const locStr = clinic.location ? `${clinic.location.city || ""} ${clinic.location.country || ""}`.toLowerCase() : "";
  if (intent.location && locStr.includes(intent.location.toLowerCase())) {
    score += 20;
    reasons.push(lang === "tr" ? `${intent.location} bölgesinde` : `Located in ${intent.location}`);
  }

  // Get matched prices — match by clinicId or clinicName
  const cPrices = pricing.filter((p: any) =>
    p.clinicId === clinic.id ||
    (p.clinicName && clinic.clinicName && p.clinicName.toLowerCase() === clinic.clinicName.toLowerCase())
  );
  let matchedPrices: MatchedPrice[] = [];

  if (intent.subTreatment) {
    const subLower = intent.subTreatment.toLowerCase();
    const exact = cPrices.filter((p: any) =>
      (p.subTreatmentName || p.treatmentName || "").toLowerCase().includes(subLower)
    );
    if (exact.length > 0) {
      matchedPrices = exact.map(toMatchedPrice);
    } else {
      // Show all prices for this clinic
      matchedPrices = cPrices.slice(0, 6).map(toMatchedPrice);
    }
  } else {
    matchedPrices = cPrices.slice(0, 6).map(toMatchedPrice);
  }

  // Budget fit
  if (intent.budgetAmount && matchedPrices.length > 0) {
    const minP = Math.min(...matchedPrices.map((p) => p.priceMin));
    if (minP <= intent.budgetAmount) {
      score += 15;
      reasons.push(lang === "tr" ? "Bütçenize uygun seçenekler mevcut" : "Options within your budget");
    }
  }

  // Language match
  const cLangs = (clinic.supportedLanguages || []).map((l: string) => l.toLowerCase());
  if (cLangs.length >= 4) { score += 5; reasons.push(lang === "tr" ? "Çok dilli destek" : "Multilingual support"); }
  if (lang === "tr" && cLangs.includes("tr")) score += 5;
  if (lang === "en" && cLangs.includes("en")) score += 5;

  // Has pricing data
  if (matchedPrices.length > 0) score += 10;

  // Rating
  if ((clinic.rating || 0) >= 4.8) score += 5;

  return {
    score,
    reason: reasons.join(". ") + (reasons.length > 0 ? "." : ""),
    matchedPrices,
  };
}

function clinicCardLocationForPreference(
  clinic: any,
  locale: string,
  city?: string | null,
  side?: string | null
): string {
  const base = formatClinicCardLocation(clinic, locale);
  if (!clinicSidePreferenceMismatch(clinic, city, side)) return base;
  const label = sidePreferenceMismatchLabel(clinic, locale);
  return label ? `${base} · ${label}` : base;
}

function clinicMatchReason(locale: string): string {
  if (locale === "nl") return "Kliniek die bij uw criteria past";
  if (locale === "sv") return "Klinik som matchar dina kriterier";
  if (locale === "de") return "Klinik, die Ihren Kriterien entspricht";
  if (locale === "en") return "Clinic matching your criteria";
  return "Kriterlerinize uyan klinik";
}

function toMatchedPrice(p: any): MatchedPrice {
  return {
    subTreatmentName: p.subTreatmentName || p.treatmentName || "—",
    priceMin: p.priceMin || 0,
    priceMax: p.priceMax || 0,
    currency: p.currency || "EUR",
    priceType: p.priceType || "package",
    duration: p.duration || "",
  };
}

/* ═══════════════════════════════════════════════════════════════════════════
   MAIN POST HANDLER
═══════════════════════════════════════════════════════════════════════════ */

export async function POST(
  req: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const routeStart = performance.now();
  let requestBody: any = {};
  let resolvedAgencyId: string | undefined = undefined;
  let agencyContextLoadMs = 0;
  let clinicPrefilterMs = 0;
  let promptBuildMs = 0;
  let openAiTotalMs = 0;
  let responseParseMs = 0;
  const clinicMatchingMs = 0;
  let requestValidationMs = 0;

  const jsonResponse = (respBody: any, init?: any) => {
    try {
      if (respBody && respBody.sessionContext) {
        // Canonical serialize at the response/persistence boundary.
        // sessionContext is client round-tripped and untrusted; serialize does
        // not authorize consent/lead/quote writes.
        respBody.sessionContext = serializeAgencySessionState(respBody.sessionContext);
      }
      if (respBody && respBody.sessionContext && resolvedAgencyId) {
        saveConversationStateAsync(resolvedAgencyId, respBody.sessionContext, requestBody?.history || [], respBody.reply, respBody.type).catch(console.error);
      }
    } catch(e) {}
    
    const totalMs = performance.now() - routeStart;
    if (typeof respBody === "object" && respBody !== null) {
      respBody.trace = {
        requestValidationMs: Math.round(requestValidationMs),
        agencyContextLoadMs: Math.round(agencyContextLoadMs),
        clinicPrefilterMs: Math.round(clinicPrefilterMs),
        promptBuildMs: Math.round(promptBuildMs),
        openAiTotalMs: Math.round(openAiTotalMs),
        responseParseMs: Math.round(responseParseMs),
        clinicMatchingMs: Math.round(clinicMatchingMs),
        totalMs: Math.round(totalMs)
      };
      console.log(`[matching-chat] Trace totalMs=${Math.round(totalMs)}`, respBody.trace);
    }
    return NextResponse.json(respBody, init);
  };

  let slug = "";
  try {
    try {
      const resolvedParams = await params;
      slug = resolvedParams?.slug || "";
    } catch {}
    if (!slug && req.url) {
      const pathParts = new URL(req.url).pathname.split("/").filter(Boolean);
      slug = pathParts.find((p, i, a) => a[i + 1] === "matching-chat") || pathParts[pathParts.length - 2] || "";
    }

    requestBody = await req.json();
    const { message, action, history = [] } = requestBody;
    // Client round-tripped sessionContext is untrusted; normalize structure and
    // downgrade client provenance claims (never treat as backend_verified).
    const sessionContext: AgencySessionState = sanitizeClientAgencyFieldProvenance(
      normalizeAgencySessionState(requestBody.sessionContext || {})
    );
    requestBody.sessionContext = sessionContext;
    const incomingPartnerRef =
      String(requestBody.partnerRef || "").trim() ||
      readPartnerRefFromSearch(String(requestBody.pageSearch || requestBody.originUrl || ""));
    if (incomingPartnerRef) {
      (sessionContext as any).partnerRef = incomingPartnerRef;
    }
    requestValidationMs = performance.now() - routeStart;

    let finalMessage = message;

    // True when finalMessage is the treatment request replayed after consent.
    // That text describes what the patient wants, never who they are, so it
    // must not be mined for intake fields.
    let isReplayedTreatmentRequest = false;

    // Structured city/side cards only update location state. They must never be
    // treated as free-text intake answers and must not restart Group 1.
    let structuredLocationAction = false;

    const adminDb = getAdminDb();
    if (!adminDb && slug !== "feelinhealthy") {
      return jsonResponse(
        { reply: "Veritabanı bağlantısı kurulamadı.", type: "text" },
        { status: 503, headers: CORS }
      );
    }

    const cacheKeyAgencySlug = `agency-config-slug:${slug}`;
    const cachedAgency = getCached<{ agencyId: string; agencyData: any; matchingConfig: any; widgetConfig: any }>(cacheKeyAgencySlug);

    let agencyId: string;
    let agencyData: any;
    let matchingConfig: any;
    let widgetConfig: any = null;

    if (cachedAgency) {
      agencyId = cachedAgency.agencyId;
      agencyData = cachedAgency.agencyData;
      matchingConfig = cachedAgency.matchingConfig;
      widgetConfig = cachedAgency.widgetConfig;
    } else {
      let agencySnap: any = null;
      try {
        if (adminDb) {
          agencySnap = await adminDb.collection("agencies")
            .where("slug", "==", slug).where("status", "==", "active").limit(1).get();
        }
      } catch (dbErr) {
        console.warn("[matching-chat] Agency DB fetch failed, using fallback if available:", dbErr);
      }

      if (!agencySnap || agencySnap.empty) {
        if (slug === "feelinhealthy") {
          agencyId = "feelinhealthy";
          agencyData = {
            name: "FeelinHealthy",
            slug: "feelinhealthy",
            privacyUrl: "https://www.feelinhealthy.com/kvkk",
            settings: { maxClinicsPerTreatmentRequest: FEELINHEALTHY_CONFIG.guestQuoteClinicSelectionLimit }
          };
          matchingConfig = {
            maxClinicsToShow: FEELINHEALTHY_CONFIG.guestQuoteClinicSelectionLimit,
            showPriceRange: false,
            showProfileLinks: true,
          };
          widgetConfig = { priceRangeEnabled: false };
        } else {
          return jsonResponse({ error: "Agency not found" }, { status: 404, headers: CORS });
        }
      } else {
        agencyId = agencySnap.docs[0].id;
        agencyData = agencySnap.docs[0].data();

        // Load Agency Matching Config
        try {
          const matchingSnap = adminDb ? await adminDb.collection("agencies").doc(agencyId).collection("config").doc("matching").get() : null;
          matchingConfig = matchingSnap && matchingSnap.exists ? matchingSnap.data() : null;
          const widgetSnap = adminDb ? await adminDb.collection("agencies").doc(agencyId).collection("config").doc("widget").get() : null;
          widgetConfig = widgetSnap && widgetSnap.exists ? widgetSnap.data() : null;
        } catch (e) {
          matchingConfig = null;
          widgetConfig = null;
        }
      }

      setCached(cacheKeyAgencySlug, { agencyId, agencyData, matchingConfig, widgetConfig }, 5 * 60 * 1000);
    }
    resolvedAgencyId = agencyId;

    sessionContext.lastUserMessage = message;
    const conversationLocale = resolveAgencyConversationLocale({
      requestLanguage: requestBody.language,
      persistedLocale: readAgencyConversationLanguage(sessionContext),
      currentMessage: message,
      history: requestBody.history,
      clinicDefaultLocale: agencyData.defaultLanguage,
    });
    Object.assign(sessionContext, persistAgencyConversationLanguage(sessionContext, conversationLocale));

    const isFeelinHealthyEarly = slug === "feelinhealthy" || agencyData.slug === "feelinhealthy";
    const configuredLimit =
      matchingConfig?.maxClinicsToShow || agencyData.settings?.maxClinicsPerTreatmentRequest;
    // Legacy platform cap of 2 is treated as unset so the agency default (3) applies.
    const maxClinics = resolveAgencyClinicLimit({
      matchingMaxClinics: configuredLimit === 2 ? undefined : configuredLimit,
      settingsMaxClinics: agencyData.settings?.maxClinicsPerTreatmentRequest === 2
        ? undefined
        : agencyData.settings?.maxClinicsPerTreatmentRequest,
      requested: isFeelinHealthyEarly ? FEELINHEALTHY_CONFIG.maxGuestClinics : undefined,
    });
    const widgetPriceClosed = widgetConfig?.priceRangeEnabled === false;
    const showPriceRange = isFeelinHealthyEarly
      ? matchingConfig?.showPriceRange === true && !widgetPriceClosed
      : matchingConfig?.showPriceRange !== false && !widgetPriceClosed;
    const showProfileLinks = matchingConfig?.showProfileLinks !== false;
    // Initialize selection arrays
    if (!sessionContext.selectedClinicIds) {
      sessionContext.selectedClinicIds = [];
    }

    // ── FeelinHealthy clinic-card structured actions (early return, no LLM) ──
    // select_clinic / view_clinic_details / request_quote must not share a quote path.
    if (isFeelinHealthyEarly && action) {
      try {
        const cardPayload = parseClinicCardAction(action);
        if (cardPayload) {
          if (!sessionContext.sessionId) {
            sessionContext.sessionId = `sess_${Date.now()}`;
          }
          const cardResult = routeClinicCardAction({
            payload: cardPayload,
            sessionContext,
          });

          if (cardResult.kind === "noop") {
            return jsonResponse(
              {
                type: "noop",
                sessionContext: cardResult.sessionContext,
                showClinicCards: false,
                shouldCreateNewLead: false,
                shouldUpdateLead: false,
              },
              { headers: CORS }
            );
          }

          if (cardResult.kind === "error") {
            return jsonResponse(
              {
                reply: cardResult.reply,
                type: cardResult.type || "text",
                sessionContext: cardResult.sessionContext,
                showClinicCards: cardResult.showClinicCards !== false,
                shouldCreateNewLead: false,
                shouldUpdateLead: false,
              },
              { status: cardResult.httpStatus || 400, headers: CORS }
            );
          }

          // select_clinic / view_clinic_details — never persist quote
          if (!cardResult.shouldPersistQuote) {
            return jsonResponse(
              {
                reply: cardResult.reply,
                type: cardResult.type || "text",
                sessionContext: cardResult.sessionContext,
                showClinicCards: cardResult.showClinicCards === true,
                shouldCreateNewLead: false,
                shouldUpdateLead: false,
                profileUrl: cardResult.profileUrl || undefined,
                openProfileInNewTab: cardResult.openProfileInNewTab === true,
              },
              { headers: CORS }
            );
          }

          // request_quote — persist before success copy; email is async after DB write.
          // Never manufacture consent here — require prior privacy_consent_response write.
          const locale =
            agencyTurnLocale(cardPayload.locale, conversationLocale);
          const quoteCtx = cardResult.sessionContext;
          if (!isQuoteContactComplete(quoteCtx)) {
            const quoteIntake = evaluateFeelinHealthyIntake(quoteCtx);
            return jsonResponse({
              reply: getGroupIntakePrompt(quoteIntake, quoteCtx, locale),
              type: "text",
              sessionContext: quoteCtx,
              showClinicCards: true,
              shouldCreateNewLead: false,
            }, { headers: CORS });
          }
          const clinicIdsForQuote =
            cardResult.clinicIdsForQuote || getAgencySelectedClinicIds(quoteCtx);
          // Session id is correlation only — consent still verified in persistAgencyQuoteRequest.
          const conversationId = String(getAgencySessionId(quoteCtx) || "");

          const { persistAgencyQuoteRequest } = await import(
            "@/lib/services/agencyQuoteRequestService"
          );
          const persistResult = await persistAgencyQuoteRequest({
            agencyId,
            conversationId,
            clinicIds: clinicIdsForQuote,
            patientEmail: String(quoteCtx.patientEmail || ""),
            patientName: getAgencyPatientName(quoteCtx),
            patientPhone: quoteCtx.patientPhone,
            patientAge: typeof quoteCtx.patientAge === "number" ? quoteCtx.patientAge : undefined,
            patientGender: quoteCtx.patientGender,
            country: quoteCtx.patientCountry,
            language: locale,
            treatmentCategory: getAgencyTreatmentContext(quoteCtx).category,
            treatmentSubcategory: getAgencyTreatmentContext(quoteCtx).subcategory,
            treatmentName: getAgencyTreatmentContext(quoteCtx).category || "",
            selectedCity: getAgencySelectedCity(quoteCtx),
            istanbulSide: getAgencyIstanbulSide(quoteCtx) || undefined,
            travelDate: getAgencyTravelDate(quoteCtx),
            conversationSummary: Array.isArray(history)
              ? history
                  .slice(-12)
                  .map((m: any) => `${m.role}: ${m.content || m.text || ""}`)
                  .join("\n")
              : "",
            source: "ai_widget",
            partnerRef: (quoteCtx as any).partnerRef || (sessionContext as any).partnerRef || null,
            aiAssisted: true,
          });

          if (!persistResult.ok) {
            const consentBlocked =
              typeof persistResult.errorCode === "string" &&
              persistResult.errorCode.startsWith("CONSENT_");
            if (consentBlocked) {
              const structuredData = getStructuredConsentData(agencyData, locale);
              const noticeUrl =
                slug === "feelinhealthy"
                  ? "https://www.feelinhealthy.com/kvkk"
                  : structuredData.privacyNoticeUrl || "https://www.feelinhealthy.com/kvkk";
              const consentTextTr =
                agencyData.privacySettings?.consentTextTr ||
                "Kriterlerinize uyan klinikleri listeleyebilmemiz ve talebinizi değerlendirebilmemiz için onayınıza ihtiyaç duyuyoruz.";
              const consentTextEn =
                agencyData.privacySettings?.consentTextEn ||
                "We need your consent to list clinics that match your criteria and evaluate your request.";
              return jsonResponse(
                {
                  reply: locale === "en" ? consentTextEn : consentTextTr,
                  type: "consent_request",
                  privacyNoticeUrl: noticeUrl,
                  privacyNoticeLabel: structuredData.privacyNoticeLabel || "Aydınlatma metnini",
                  consentStructured: {
                    consentTextBeforeLink:
                      structuredData.consentTextBeforeLink ||
                      "Kriterlerinize uyan klinikleri listeleyebilmemiz ve talebinizi değerlendirebilmemiz için paylaşacağınız kişisel ve sağlıkla ilgili verileri işlememize yönelik onayınıza ihtiyaç duyuyoruz. ",
                    privacyNoticeLabel: structuredData.privacyNoticeLabel || "Aydınlatma metnini",
                    privacyNoticeUrl: noticeUrl,
                    consentTextAfterLink:
                      structuredData.consentTextAfterLink || " inceleyerek devam edebilirsiniz.",
                  },
                  consentVersion:
                    agencyData.privacySettings?.version || "v1.0",
                  sessionContext: quoteCtx,
                  showClinicCards: false,
                  shouldCreateNewLead: false,
                  shouldUpdateLead: false,
                  quotePersistError: persistResult.errorCode,
                },
                { headers: CORS }
              );
            }
            return jsonResponse(
              {
                reply: requestQuoteFailureCopy(locale),
                type: "text",
                sessionContext: quoteCtx,
                showClinicCards: false,
                shouldCreateNewLead: false,
                shouldUpdateLead: false,
                quotePersistError: persistResult.errorCode,
              },
              { headers: CORS }
            );
          }

          Object.assign(
            quoteCtx,
            recordTreatmentQuoteSuccess(quoteCtx, {
              treatment:
                getAgencyTreatmentContext(quoteCtx).category ||
                persistResult.treatmentCycleKey,
              quoteId: persistResult.quoteId!,
              leadId: persistResult.leadId,
            })
          );
          delete quoteCtx.__fhQuoteRequestedByCardAction;

          const membership = claimPostQuoteMembershipMessage({
            sessionContext: quoteCtx,
            locale,
            agencyDisplayName: agencyData?.name || "FeelinHealthy",
            conversationId: quoteCtx.sessionId,
            quoteId: persistResult.quoteId,
            leadId: persistResult.leadId,
          });
          Object.assign(quoteCtx, membership.sessionContext);

          return jsonResponse(
            {
              reply: requestQuoteSuccessCopy(locale, cardPayload.clinicName),
              followUpReplies: membership.message
                ? [{ role: "assistant", text: membership.message, type: "text" }]
                : undefined,
              type: "text",
              sessionContext: quoteCtx,
              showClinicCards: false,
              shouldCreateNewLead: false,
              shouldUpdateLead: false,
              leadId: persistResult.leadId,
              quoteId: persistResult.quoteId,
            },
            { headers: CORS }
          );
        }
      } catch (cardErr) {
        console.error(
          "[matching-chat] clinic card action failed",
          cardErr instanceof Error ? cardErr.message : cardErr
        );
        // Fall through only for non-card actions; for known card types return safe reply.
        const safePayload = parseClinicCardAction(action);
        if (safePayload?.action === "select_clinic") {
          const safeCtx = enterClinicCoordinator(sessionContext, {
            id: String(safePayload.clinicId),
            name: String(safePayload.clinicName || "Selected clinic"),
          });
          safeCtx.conversationStage = "selected_clinic";
          return jsonResponse(
            {
              reply:
                agencyTurnLocale(safePayload.locale, conversationLocale) === "tr"
                  ? "Harika, bu klinikle devam ediyoruz. Klinik, doktorlar, tedavi süreci, fiyatlandırma veya randevu hakkında merak ettiklerinizi sorabilirsiniz."
                  : "Great — we're continuing with this clinic. You can ask about the clinic, doctors, treatment process, pricing, or appointments.",
              type: "clinic_selected",
              sessionContext: safeCtx,
              showClinicCards: false,
              shouldCreateNewLead: false,
              shouldUpdateLead: false,
            },
            { headers: CORS }
          );
        }
      }

      // Guest selection panel (automatic / manual / complete) — deterministic, no LLM.
      if (isClinicSelectionPanelAction(action)) {
        if (!sessionContext.sessionId) {
          sessionContext.sessionId = `sess_${Date.now()}`;
        }
        const locale = agencyTurnLocale(action.locale, conversationLocale);
        const panelType = (action.type || action.action) as
          | "clinic_selection_mode"
          | "clinic_selection_update"
          | "clinic_selection_complete";
        const panelResult = handleClinicSelectionPanelAction({
          type: panelType,
          mode: action.mode,
          action: action.action,
          clinicId: action.clinicId,
          clinicName: action.clinicName,
          recommendedClinicIds: action.recommendedClinicIds,
          sessionContext,
          locale,
        });

        if (panelResult.kind === "error") {
          return jsonResponse(
            {
              reply: panelResult.reply,
              type: panelResult.type || "text",
              sessionContext: panelResult.sessionContext,
              showClinicCards: panelResult.showClinicCards !== false,
              shouldCreateNewLead: false,
              shouldUpdateLead: false,
            },
            { status: panelResult.httpStatus || 400, headers: CORS }
          );
        }

        if (!panelResult.shouldPersistQuote) {
          return jsonResponse(
            {
              reply: panelResult.reply,
              type: panelResult.type || "text",
              sessionContext: panelResult.sessionContext,
              showClinicCards: panelResult.showClinicCards === true,
              shouldCreateNewLead: false,
              shouldUpdateLead: false,
            },
            { headers: CORS }
          );
        }

        const quoteCtx = panelResult.sessionContext;
        const clinicIdsForQuote =
          panelResult.clinicIdsForQuote || getAgencySelectedClinicIds(quoteCtx);
        // Session id is correlation only — consent still verified in persistAgencyQuoteRequest.
        const conversationId = String(getAgencySessionId(quoteCtx) || "");

        // Never manufacture consent on clinic selection — require prior consent write.
        const { persistAgencyQuoteRequest } = await import(
          "@/lib/services/agencyQuoteRequestService"
        );
        const persistResult = await persistAgencyQuoteRequest({
          agencyId,
          conversationId,
          clinicIds: clinicIdsForQuote,
          patientEmail: String(quoteCtx.patientEmail || ""),
          patientName: getAgencyPatientName(quoteCtx),
          patientPhone: quoteCtx.patientPhone,
          patientAge: typeof quoteCtx.patientAge === "number" ? quoteCtx.patientAge : undefined,
          patientGender: quoteCtx.patientGender,
          country: quoteCtx.patientCountry,
          language: locale,
          treatmentCategory: getAgencyTreatmentContext(quoteCtx).category,
          treatmentSubcategory: getAgencyTreatmentContext(quoteCtx).subcategory,
          treatmentName: getAgencyTreatmentContext(quoteCtx).category || "",
          selectedCity: getAgencySelectedCity(quoteCtx),
          istanbulSide: getAgencyIstanbulSide(quoteCtx) || undefined,
          travelDate: getAgencyTravelDate(quoteCtx),
          conversationSummary: Array.isArray(history)
            ? history
                .slice(-12)
                .map((m: any) => `${m.role}: ${m.content || m.text || ""}`)
                .join("\n")
            : "",
          source: "ai_widget",
          partnerRef: (quoteCtx as any).partnerRef || (sessionContext as any).partnerRef || null,
          aiAssisted: true,
        });

        if (!persistResult.ok) {
          const consentBlocked =
            typeof persistResult.errorCode === "string" &&
            persistResult.errorCode.startsWith("CONSENT_");
          if (consentBlocked) {
            const structuredData = getStructuredConsentData(agencyData, locale);
            const noticeUrl =
              slug === "feelinhealthy"
                ? "https://www.feelinhealthy.com/kvkk"
                : structuredData.privacyNoticeUrl || "https://www.feelinhealthy.com/kvkk";
            const consentTextTr =
              agencyData.privacySettings?.consentTextTr ||
              "Kriterlerinize uyan klinikleri listeleyebilmemiz ve talebinizi değerlendirebilmemiz için onayınıza ihtiyaç duyuyoruz.";
            const consentTextEn =
              agencyData.privacySettings?.consentTextEn ||
              "We need your consent to list clinics that match your criteria and evaluate your request.";
            return jsonResponse(
              {
                reply: locale === "en" ? consentTextEn : consentTextTr,
                type: "consent_request",
                privacyNoticeUrl: noticeUrl,
                privacyNoticeLabel: structuredData.privacyNoticeLabel || "Aydınlatma metnini",
                consentStructured: {
                  consentTextBeforeLink:
                    structuredData.consentTextBeforeLink ||
                    "Kriterlerinize uyan klinikleri listeleyebilmemiz ve talebinizi değerlendirebilmemiz için paylaşacağınız kişisel ve sağlıkla ilgili verileri işlememize yönelik onayınıza ihtiyaç duyuyoruz. ",
                  privacyNoticeLabel: structuredData.privacyNoticeLabel || "Aydınlatma metnini",
                  privacyNoticeUrl: noticeUrl,
                  consentTextAfterLink:
                    structuredData.consentTextAfterLink || " inceleyerek devam edebilirsiniz.",
                },
                consentVersion: agencyData.privacySettings?.version || "v1.0",
                sessionContext: quoteCtx,
                showClinicCards: true,
                shouldCreateNewLead: false,
                shouldUpdateLead: false,
                quotePersistError: persistResult.errorCode,
              },
              { headers: CORS }
            );
          }
          return jsonResponse(
            {
              reply: requestQuoteFailureCopy(locale),
              type: "text",
              sessionContext: quoteCtx,
              showClinicCards: true,
              shouldCreateNewLead: false,
              shouldUpdateLead: false,
              quotePersistError: persistResult.errorCode,
            },
            { headers: CORS }
          );
        }

        Object.assign(
          quoteCtx,
          recordTreatmentQuoteSuccess(quoteCtx, {
            treatment:
              getAgencyTreatmentContext(quoteCtx).category ||
              persistResult.treatmentCycleKey,
            quoteId: persistResult.quoteId!,
            leadId: persistResult.leadId,
          })
        );
        quoteCtx.clinicSelectionStatus = "completed";
        delete quoteCtx.__fhQuoteRequestedByCardAction;

        const membership = claimPostQuoteMembershipMessage({
          sessionContext: quoteCtx,
          locale,
          agencyDisplayName: agencyData?.name || "FeelinHealthy",
          conversationId: quoteCtx.sessionId,
          quoteId: persistResult.quoteId,
          leadId: persistResult.leadId,
        });
        Object.assign(quoteCtx, membership.sessionContext);

        return jsonResponse(
          {
            reply: requestQuoteSuccessCopy(locale),
            followUpReplies: membership.message
              ? [{ role: "assistant", text: membership.message, type: "text" }]
              : undefined,
            type: "text",
            sessionContext: quoteCtx,
            showClinicCards: false,
            shouldCreateNewLead: false,
            shouldUpdateLead: false,
            leadId: persistResult.leadId,
            quoteId: persistResult.quoteId,
          },
          { headers: CORS }
        );
      }
    }

    // Handle system actions
    if (action) {
      if (action.type === "clinic_selected") {
        Object.assign(
          sessionContext,
          enterClinicCoordinator(sessionContext, {
            id: String(action.clinicId || sessionContext.lastFocusedClinicId || ""),
            name: String(action.clinicName || sessionContext.lastFocusedClinicName || "Selected clinic"),
          })
        );
        // FeelinHealthy: never send clinic selection through the LLM — deterministic reply.
        if (slug === "feelinhealthy" || agencyData.slug === "feelinhealthy") {
          sessionContext.conversationStage = "selected_clinic";
          const locale = agencyTurnLocale(action.locale, conversationLocale);
          return jsonResponse(
            {
              reply:
                locale === "tr"
                  ? "Harika, bu klinikle devam ediyoruz. Klinik, doktorlar, tedavi süreci, fiyatlandırma veya randevu hakkında merak ettiklerinizi sorabilirsiniz."
                  : "Great — we're continuing with this clinic. You can ask about the clinic, doctors, treatment process, pricing, or appointments.",
              type: "clinic_selected",
              sessionContext,
              showClinicCards: false,
              shouldCreateNewLead: false,
              shouldUpdateLead: false,
            },
            { headers: CORS }
          );
        }
        finalMessage =
          `[SİSTEM AKSİYONU: Kullanıcı arayüzden 'Bu Klinikle Devam Et' butonuna tıklayarak '${action.clinicName}' kliniğini seçti. Lütfen bu seçimi doğal ve profesyonel bir şekilde onayla, klinik hakkında çok kısa bilgi ver ve ardından HEMEN lead toplama aşamasının İLK sorusu olan Ad Soyad bilgisini iste.]`;
      } else if (action.type === "clinic_info") {
        sessionContext.lastFocusedClinicId = action.clinicId;
        sessionContext.lastFocusedClinicName = action.clinicName;
        // Soft focus only — coordinator role requires explicit clinic_selected / leadStage.
        finalMessage = `[SİSTEM AKSİYONU: Kullanıcı arayüzden 'Daha Fazla Bilgi' butonuna tıklayarak '${action.clinicName}' hakkında bilgi istedi. Lütfen klinik hakkında genel bilgi ver, öne çıkan özelliklerini veya doktorlarını sırala. En sonda bu klinikle devam etmek isteyip istemediğini sor. (Henüz lead toplamaya başlama)]`;
      } else if (action.type === "lead_capture") {
        const currentSelected = new Set<string>(getAgencySelectedClinicIds(sessionContext));
        currentSelected.add(action.clinicId);
        sessionContext.selectedClinicIds = Array.from(currentSelected);
        Object.assign(
          sessionContext,
          enterClinicCoordinator(sessionContext, {
            id: String(action.clinicId || ""),
            name: String(action.clinicName || "Selected clinic"),
          })
        );
        finalMessage =
          slug === "feelinhealthy" && sessionContext.patientName && sessionContext.patientEmail
            ? `[SİSTEM AKSİYONU: Hasta '${action.clinicName}' için teklif istedi. Backend state: clinic_selected. Clinic Patient Coordinator olarak onayla; intake tamamsa Ad/e-posta tekrar isteme. Röntgen, süre, transfer, fiyat açıklaması gibi klinik sorularına bu klinik bilgisiyle cevap ver.]`
            : `[SİSTEM AKSİYONU: Kullanıcı arayüzden 'Teklif İste' butonuna tıklayarak '${action.clinicName}' kliniği için teklif almak istediğini belirtti. Lütfen HEMEN lead toplama aşamasının İLK sorusu olan Ad Soyad bilgisini iste.]`;
      } else if (action.type === "patient_email_submission") {
        const { normalizeEmail, isValidEmail } = await import("@/lib/utils/emailValidation");
        const normalized = normalizeEmail(action.email);
        if (isValidEmail(normalized)) {
          finalMessage = `[SİSTEM AKSİYONU: Kullanıcı e-posta formunu doldurarak geçerli bir e-posta adresi iletti: ${normalized}. Lütfen bunu onayla ve lead toplama aşamasına kaldığın yerden devam et.]`;
          sessionContext.patientEmail = normalized ?? undefined;
          sessionContext.patientEmailStatus = "verified_format";
        } else {
          return jsonResponse({
            reply: action.locale === "tr"
              ? "Bu e-posta adresinde küçük bir yazım hatası olabilir. Kontrol ederek yeniden paylaşabilir misiniz?"
              : "There may be a small typo in this email address. Could you check it and share it again?",
            type: "text",
            sessionContext,
            showClinicCards: false
          }, { headers: CORS });
        }
      } else if (action.type === "clinic_selection_mode") {
        if (action.mode === "automatic") {
           const recommended = sessionContext.lastRecommendedClinicIds || [];
           sessionContext.clinicSelectionMode = "automatic";
           sessionContext.selectedClinicIds = recommended.slice(0, maxClinics);
           sessionContext.clinicSelectionStatus = "in_progress";
           finalMessage = `[SİSTEM AKSİYONU: Kullanıcı 'Tüm uygun kliniklerden teklif al' seçeneğini seçti. Sistem en uygun olan ${sessionContext.selectedClinicIds.length} kliniği seçti. Lütfen seçilen klinikleri kullanıcıya listeleyerek özetle ve seçimlerini değiştirebileceklerini veya bu kliniklerle devam edebileceklerini belirt. Henüz lead toplama aşamasına geçme.]`;
        } else if (action.mode === "manual") {
           sessionContext.clinicSelectionMode = "manual";
           sessionContext.clinicSelectionStatus = "in_progress";
           finalMessage = `[SİSTEM AKSİYONU: Kullanıcı 'Klinikleri tek tek seç' seçeneğini seçti. Lütfen klinik kartları üzerinden seçim yapmasını bekle. En fazla ${maxClinics} klinik seçilebileceğini hatırlat.]`;
        }
      } else if (action.type === "clinic_selection_update") {
        sessionContext.clinicSelectionMode = "manual";
        sessionContext.clinicSelectionStatus = "in_progress";
        const currentSelected = new Set<string>(getAgencySelectedClinicIds(sessionContext));
        
        if (action.action === "select") {
          if (currentSelected.size >= maxClinics) {
             return jsonResponse({
                reply: action.locale === "tr" 
                  ? `Aynı talep için en fazla ${maxClinics} klinik seçebilirsiniz. Yeni bir klinik seçmek için mevcut seçimlerinizden birini kaldırabilirsiniz.`
                  : `You can select up to ${maxClinics} clinics for the same request. Remove one of your current selections to choose another clinic.`,
                type: "text",
                sessionContext,
                showClinicCards: false
             }, { headers: CORS });
          }
          currentSelected.add(action.clinicId);
          sessionContext.selectedClinicIds = Array.from(currentSelected);
          // FeelinHealthy "Bu Klinikle Devam Et" is a firm clinic choice → enter coordinator.
          if (slug === "feelinhealthy" && action.clinicId) {
            Object.assign(
              sessionContext,
              enterClinicCoordinator(sessionContext, {
                id: String(action.clinicId),
                name: String(action.clinicName || "Selected clinic"),
              })
            );
            finalMessage =
              `[SİSTEM AKSİYONU: Hasta '${action.clinicName}' kliniğini seçti. Backend state: clinic_selected. Clinic Patient Coordinator rolündesin. Keşif/matching/şehir/yaka/tedavi tekrar SORMA. Eksikse yalnızca seyahat tarihini sor; intake tamsa teklif talebini onayla ve tamamla.]`;
          } else {
            finalMessage = `[SİSTEM AKSİYONU: Kullanıcı ${action.clinicName} kliniğini seçti. Toplam seçilen klinik sayısı: ${currentSelected.size}/${maxClinics}. Sadece 'Seçiminiz kaydedildi, başka klinik seçebilir veya devam edebilirsiniz' diyerek kısa bir yanıt ver.]`;
          }
        } else if (action.action === "deselect") {
          currentSelected.delete(action.clinicId);
          sessionContext.selectedClinicIds = Array.from(currentSelected);
          finalMessage = `[SİSTEM AKSİYONU: Kullanıcı ${action.clinicName} kliniğinin seçimini kaldırdı. Toplam seçilen klinik sayısı: ${currentSelected.size}/${maxClinics}.]`;
        }
      } else if (action.type === "clinic_selection_complete") {
        sessionContext.clinicSelectionStatus = "completed";
        const primaryId = sessionContext.selectedClinicIds?.[0];
        if (slug === "feelinhealthy" && primaryId) {
          Object.assign(
            sessionContext,
            enterClinicCoordinator(sessionContext, {
              id: String(primaryId),
              name: String(sessionContext.selectedClinicName || sessionContext.lastFocusedClinicName || "Selected clinic"),
            })
          );
          finalMessage =
            `[SİSTEM AKSİYONU: Klinik seçimi tamamlandı (${sessionContext.selectedClinicIds?.length || 0} klinik). Backend state: clinic_selected. Matching yeniden başlatma. Eksikse seyahat tarihini sor; aksi halde teklif talebini tamamla.]`;
        } else {
          finalMessage = `[SİSTEM AKSİYONU: Kullanıcı klinik seçimini tamamladı. Seçilen toplam klinik sayısı: ${sessionContext.selectedClinicIds?.length || 0}. Artık lead toplama sürecine (Ad Soyad vb.) geçebilirsin.]`;
        }
      } else if (action.type === "privacy_consent_response") {
        const { saveConsentRecord, resolveAgencyConsentVersion } = await import(
          "@/lib/services/agencyConsentService"
        );
        const consentLang = String(action.locale || requestBody.language || "tr").toLowerCase().slice(0, 2);
        const consentStatus = action.action === "accept" ? "accepted" : "declined";
        const privacyVersion = resolveAgencyConsentVersion(agencyData.privacySettings);

        const sid = sessionContext.sessionId || `sess_${Date.now()}`;
        sessionContext.sessionId = sid;

        const savedConsent = await saveConsentRecord(
          agencyId,
          sid,
          consentStatus as any,
          privacyVersion,
          consentLang,
          "agency_widget",
          {
            consentText: getStructuredConsentData(agencyData, consentLang).rawFallbackText,
            privacyUrl: "https://www.feelinhealthy.com/kvkk",
          }
        );
        if (!savedConsent && consentStatus === "accepted") {
          return jsonResponse({
            reply: consentLang === "tr"
              ? "Onayınızı kaydedemedik. Lütfen tekrar deneyin."
              : "We could not save your consent. Please try again.",
            type: "text",
            sessionContext,
            showClinicCards: false,
            consentSaveError: "CONSENT_SAVE_FAILED",
          }, { headers: CORS });
        }

        if (consentStatus === "declined") {
          sessionContext.quoteConsent = false;
          delete sessionContext.patientName;
          delete sessionContext.patientEmail;
          delete sessionContext.patientPhone;
          delete sessionContext.patientAge;
          delete sessionContext.patientGender;
          delete (sessionContext as { medicalNotes?: unknown }).medicalNotes;
          const contactEmail = agencyData.contactEmail || agencyData.settings?.notificationEmail || null;
          const whatsapp = agencyData.whatsapp || agencyData.settings?.whatsapp || null;
          const contactLineTr = [
            contactEmail ? `E-posta: ${contactEmail}` : null,
            whatsapp ? `WhatsApp: ${whatsapp}` : null,
          ].filter(Boolean).join(" · ");
          const contactLineEn = [
            contactEmail ? `Email: ${contactEmail}` : null,
            whatsapp ? `WhatsApp: ${whatsapp}` : null,
          ].filter(Boolean).join(" · ");
          return jsonResponse({
            reply: consentLang === "tr"
              ? `Onay vermediğiniz için kişisel veya sağlık verisi kaydetmiyoruz.${contactLineTr ? ` Bize şu kanallardan ulaşabilirsiniz: ${contactLineTr}` : " İletişim için WhatsApp veya e-posta kullanabilirsiniz."}`
              : consentLang === "nl"
                ? `Omdat u geen toestemming geeft, bewaren we geen persoonlijke of gezondheidsgegevens.${contactLineEn ? ` U kunt ons bereiken via: ${contactLineEn}` : " U kunt ons bereiken via WhatsApp of e-mail."}`
                : consentLang === "sv"
                  ? `Eftersom du inte ger samtycke sparar vi inga person- eller hälsouppgifter.${contactLineEn ? ` Du kan nå oss via: ${contactLineEn}` : " Du kan kontakta oss via WhatsApp eller e-post."}`
                  : consentLang === "de"
                    ? `Da Sie keine Einwilligung geben, speichern wir keine persönlichen oder gesundheitsbezogenen Daten.${contactLineEn ? ` Sie erreichen uns über: ${contactLineEn}` : " Sie können uns per WhatsApp oder E-Mail kontaktieren."}`
                    : `Because consent was declined, we do not store personal or health data.${contactLineEn ? ` You can reach us via: ${contactLineEn}` : " You can contact us by WhatsApp or email."}`,
            type: "consent_declined",
            sessionContext,
            showClinicCards: false,
            contactEmail,
            whatsapp,
          }, { headers: CORS });
        }

        // Consent accepted — set flag and re-process pending message if available
        sessionContext.quoteConsent = true;
        let pendingMsg =
          sessionContext.pendingUserMessage || sessionContext.pendingHealthRequest || "";
        // If client dropped pending fields, recover the original health command from history
        // (last user turn that is not a consent accept/decline label).
        if (!pendingMsg && Array.isArray(history)) {
          const consentLabel =
            /^(kabul ediyorum|reddediyorum|i accept|i decline|onaylıyorum|onayliyorum|ik ga akkoord|ik weiger|jag godkänner|jag avböjer|ich stimme zu|ich lehne ab)$/i;
          for (let i = history.length - 1; i >= 0; i--) {
            const turn = history[i];
            const role = String(turn?.role || "").toLowerCase();
            const content = String(turn?.content || turn?.text || "").trim();
            if ((role === "user" || role === "human") && content && !consentLabel.test(content)) {
              pendingMsg = content;
              break;
            }
          }
        }
        if (pendingMsg) {
          sessionContext.pendingHealthRequest =
            sessionContext.pendingHealthRequest || pendingMsg;
          Object.assign(sessionContext, ensureTreatmentFromPending(sessionContext, pendingMsg));
          finalMessage = pendingMsg;
          isReplayedTreatmentRequest = true;
          delete sessionContext.pendingUserMessage;
        } else {
          finalMessage = consentLang === "tr"
            ? "Onayım var, tedavi ihtiyacım hakkında bilgi vermek istiyorum."
            : "I have given my consent, I would like to provide information about my treatment needs.";
        }
      } else if (action.type === "select_treatment_city") {
        structuredLocationAction = true;
        const cityLang = agencyTurnLocale(action.locale, conversationLocale);
        const isEn = cityLang !== "tr";
        const cityValue = String(action.city || action.value || "").toLowerCase();
        const applied = applyStructuredLocationAction(sessionContext, {
          type: "select_treatment_city",
          city: cityValue,
          value: cityValue,
          actionId: action.actionId || action.idempotencyKey,
        });
        Object.assign(sessionContext, applied.ctx);
        if (cityValue === "undecided" || cityValue === "travel_help") {
          finalMessage = isEn
            ? "I’m not sure about the city yet. Could you help based on travel and transfer plans?"
            : "Henüz şehir konusunda karar vermedim. Ulaşım ve seyahat planıma göre yardımcı olur musunuz?";
        } else if (cityValue) {
          sessionContext.lastLocation = getCityDisplayName(cityValue, cityLang);
          finalMessage = applied.idempotentSkip
            ? (isEn
              ? `Continuing with ${getCityDisplayName(cityValue, "en")}.`
              : `${getCityDisplayName(cityValue, "tr")} ile devam ediyoruz.`)
            : (isEn
              ? `I prefer ${getCityDisplayName(cityValue, "en")}. Please continue with suitable clinics there.`
              : `${getCityDisplayName(cityValue, "tr")} tercih ediyorum. Uygun kuruluşlarla devam edelim.`);
        }
      } else if (action.type === "side_selection" || action.type === "select_istanbul_side") {
        structuredLocationAction = true;
        const sideLang = agencyTurnLocale(action.locale, conversationLocale);
        const isEn = sideLang !== "tr";
        const applied = applyStructuredLocationAction(sessionContext, {
          type: "side_selection",
          side: action.side,
          actionId: action.actionId || action.idempotencyKey,
        });
        Object.assign(sessionContext, applied.ctx);
        if (action.side === "european" || action.side === "anatolian") {
          sessionContext.lastLocation = action.side === "anatolian" ? "İstanbul Anadolu Yakası" : "İstanbul Avrupa Yakası";
          finalMessage = action.side === "european"
            ? (isEn ? "I prefer Istanbul European Side. Please list clinics that match my criteria." : "İstanbul Avrupa Yakası'nı tercih ediyorum. Uygun klinikleri listeleyebilir misiniz?")
            : (isEn ? "I prefer Istanbul Anatolian Side. Please list clinics that match my criteria." : "İstanbul Anadolu Yakası'nı tercih ediyorum. Uygun klinikleri listeleyebilir misiniz?");
        } else if (action.side === "unsure") {
          finalMessage = isEn
            ? "I am not sure between the European and Anatolian sides. Could you help guide me based on my arrival airport or hotel area?"
            : "İstanbul'un iki yakası arasında emin değilim. Havaalanı veya otel bölgesine göre bana yardımcı olabilir misiniz?";
        }
      } else if (action.type === "branch_side_confirm") {
        structuredLocationAction = true;
        const sideLang = agencyTurnLocale(action.locale, conversationLocale);
        const isEn = sideLang !== "tr";
        const applied = applyStructuredLocationAction(sessionContext, {
          type: "branch_side_confirm",
          side: action.side,
          action: action.action,
          actionId: action.actionId || action.idempotencyKey,
        });
        Object.assign(sessionContext, applied.ctx);
        if (action.action === "confirm" && (action.side === "anatolian" || action.side === "european")) {
          sessionContext.lastLocation = action.side === "anatolian" ? "İstanbul Anadolu Yakası" : "İstanbul Avrupa Yakası";
          finalMessage = action.side === "anatolian"
            ? (isEn ? "Yes, please show options on the Anatolian Side." : "Evet, Anadolu Yakası'ndaki seçenekleri değerlendirmek istiyorum.")
            : (isEn ? "Yes, please show options on the European Side." : "Evet, Avrupa Yakası'ndaki seçenekleri değerlendirmek istiyorum.");
        } else {
          finalMessage = isEn
            ? "No, I would like to explore options in other cities."
            : "Hayır, İstanbul dışındaki diğer şehir seçeneklerini görmek istiyorum.";
        }
      }
    }

    if (!finalMessage) {
      return jsonResponse({ error: "message or action is required" }, { status: 400, headers: CORS });
    }

    /* ── DETERMINISTIC INTERCEPTORS (PHASE 3) ── */
    const { requireAcceptedAgencyConsent } = await import("@/lib/services/agencyConsentService");
    
    const ctx: SessionContext = sessionContext || {};
    if (!ctx.sessionId) {
      ctx.sessionId = `sess_${Date.now()}`;
    }

    const isFeelinHealthy = slug === "feelinhealthy" || agencyData.slug === "feelinhealthy";

    // Explicit patient request to leave Clinic Coordinator → Network Advisor.
    // Entering coordinator is backend-state-only; exiting requires explicit rediscovery language.
    if (
      resolveAssistantRole(ctx) === "clinic_coordinator" &&
      isExplicitReturnToNetworkDiscovery(finalMessage || message)
    ) {
      Object.assign(ctx, exitToNetworkAdvisor(ctx));
    }

    // On-site membership / sign-up how-to (FeelinHealthy embed) — never "go to the website".
    if (isFeelinHealthy && isMembershipHowToIntent(finalMessage || message)) {
      const membershipLang = conversationLocale === "tr" ? "tr" : "en";
      const { resolveAgencyBrand } = await import("@/lib/agency/resolveAgencyBrand");
      const brand = resolveAgencyBrand(agencyData);
      return jsonResponse(
        {
          reply: getOnSiteMembershipGuidance({
            locale: membershipLang,
            agencyDisplayName: brand.displayName,
          }),
          type: "text",
          sessionContext: ctx,
          showClinicCards: false,
          stage: (ctx as any).conversationStage || null,
        },
        { headers: CORS }
      );
    }

    // While Group 1 is open a bare full name is a legitimate answer, so the
    // extractor is told a name is expected. Never before consent — treatment
    // requests must not be parsed as names, and treatment must still extract.
    // For open Group 2/3 fields, pass the most helpful expected slot so fuzzy
    // country / travel answers are accepted without demanding a rigid format.
    let expectedIntakeSlot: string | undefined;
    if (
      isFeelinHealthy &&
      ctx.quoteConsent === true &&
      !isReplayedTreatmentRequest &&
      !structuredLocationAction &&
      resolveAssistantRole(ctx) !== "clinic_coordinator"
    ) {
      const intakeNow = evaluateFeelinHealthyIntake(ctx);
      if (!intakeNow.group1Complete) {
        expectedIntakeSlot = intakeNow.missingFieldsInCurrentGroup.includes("travelDate")
          ? "travelDate"
          : "patientName";
      } else if (!intakeNow.group2Complete) {
        expectedIntakeSlot = intakeNow.missingFieldsInCurrentGroup.includes("patientName")
          ? "patientName"
          : "email";
      }
    }

    // Intent Router & Slot Extractor Evaluation for Agency
    const agencySlotsExtracted = SlotExtractor.extractSlots(
      finalMessage || message || "",
      {
        fullName: ctx.patientName,
        phone: ctx.patientPhone,
        email: ctx.patientEmail,
        treatment: getAgencyTreatmentContext(ctx).category
      },
      conversationLocale,
      "Europe/Istanbul",
      expectedIntakeSlot
    );

    const agencyIntentResult = IntentRouter.classifyConversationIntent({
      message: finalMessage || message || "",
      collectedSlots: {
        fullName: ctx.patientName,
        phone: ctx.patientPhone,
        email: ctx.patientEmail,
        treatment: getAgencyTreatmentContext(ctx).category
      },
      activeTreatment: getAgencyTreatmentContext(ctx).category,
      activeClinic: ctx.selectedClinicName || ctx.lastFocusedClinicName,
      agencyContext: {
        agencyId,
        agencySlug: slug
      },
      locale: agencyData.defaultLanguage || "tr"
    });

    if (agencyIntentResult.intent === "emergency") {
      return NextResponse.json({
        responseType: "chat_message",
        reply: formatEmergencyResponse(null, agencyData.defaultLanguage || "tr"),
        sessionContext: serializeAgencySessionState(ctx)
      }, { headers: CORS });
    }

    if (
      !structuredLocationAction &&
      agencyIntentResult.clarificationNeeded &&
      agencyIntentResult.clarificationPrompt
    ) {
      return NextResponse.json({
        responseType: "chat_message",
        reply: agencyIntentResult.clarificationPrompt,
        quickReplies: agencyIntentResult.suggestedOptions || [],
        sessionContext: serializeAgencySessionState(ctx)
      }, { headers: CORS });
    }

    if (agencySlotsExtracted.extracted.treatment && !ctx.lastTreatmentCategory) {
      Object.assign(
        ctx,
        updateAgencyFieldWithProvenanceNow(
          ctx,
          "lastTreatmentCategory",
          agencySlotsExtracted.extracted.treatment,
          { source: "llm_extracted", confidence: "medium", note: "slot_treatment" }
        ).state
      );
    }
    // Turkish "İmplant" must not lose treatment across consent / intake.
    if (isFeelinHealthy) {
      Object.assign(
        ctx,
        ensureTreatmentFromPending(
          ctx,
          `${finalMessage || ""} ${message || ""} ${ctx.pendingHealthRequest || ""}`
        )
      );
      // Mid-chat treatment switch (e.g. implant → saç ekimi after empty match).
      const treatmentUpdate = applyDetectedTreatmentUpdate(ctx, {
        message: finalMessage || message,
        extractedTreatment: agencySlotsExtracted.extracted.treatment,
      });
      Object.assign(ctx, treatmentUpdate.ctx);
      if (treatmentUpdate.changed) {
        (ctx as any).__forceClinicMatching = true;
        Object.assign(
          ctx,
          updateAgencyFieldWithProvenanceNow(
            ctx,
            "lastTreatmentCategory",
            ctx.lastTreatmentCategory,
            { source: "user_explicit", confidence: "high", note: "treatment_switch" },
            { force: true }
          ).state
        );
      }
    }

    // The replayed treatment request and structured city/side actions must never
    // write intake fields. City/side cards only update location state.
    if (!isReplayedTreatmentRequest && !structuredLocationAction) {
      if (agencySlotsExtracted.extracted.fullName && !ctx.patientName) {
        Object.assign(
          ctx,
          updateAgencyFieldWithProvenanceNow(
            ctx,
            "patientName",
            agencySlotsExtracted.extracted.fullName,
            { source: "llm_extracted", confidence: "medium", note: "slot_name" }
          ).state
        );
      }
      if (
        agencySlotsExtracted.extracted.firstName &&
        isPlausiblePatientFullName(
          [agencySlotsExtracted.extracted.firstName, agencySlotsExtracted.extracted.lastName]
            .filter(Boolean)
            .join(" ")
        )
      ) {
        ctx.firstName = agencySlotsExtracted.extracted.firstName;
      }
      if (
        agencySlotsExtracted.extracted.lastName &&
        isPlausiblePatientFullName(
          [agencySlotsExtracted.extracted.firstName || ctx.firstName, agencySlotsExtracted.extracted.lastName]
            .filter(Boolean)
            .join(" ")
        )
      ) {
        ctx.lastName = agencySlotsExtracted.extracted.lastName;
      }
      if (agencySlotsExtracted.extracted.phone && !ctx.patientPhone) {
        Object.assign(
          ctx,
          updateAgencyFieldWithProvenanceNow(
            ctx,
            "patientPhone",
            agencySlotsExtracted.extracted.phone,
            { source: "llm_extracted", confidence: "medium", note: "slot_phone" }
          ).state
        );
      }
      if (agencySlotsExtracted.extracted.email && !ctx.patientEmail) {
        Object.assign(
          ctx,
          updateAgencyFieldWithProvenanceNow(
            ctx,
            "patientEmail",
            agencySlotsExtracted.extracted.email,
            { source: "llm_extracted", confidence: "medium", note: "slot_email" }
          ).state
        );
      }
      if (agencySlotsExtracted.extracted.patientAge !== undefined && agencySlotsExtracted.extracted.patientAge !== null && ctx.patientAge === undefined) {
        ctx.patientAge = agencySlotsExtracted.extracted.patientAge;
        ctx.age = agencySlotsExtracted.extracted.patientAge;
      }
      if (agencySlotsExtracted.extracted.age !== undefined && agencySlotsExtracted.extracted.age !== null && ctx.age === undefined) {
        ctx.age = agencySlotsExtracted.extracted.age;
        if (ctx.patientAge === undefined) ctx.patientAge = agencySlotsExtracted.extracted.age;
      }
      if (agencySlotsExtracted.extracted.patientGender && !ctx.patientGender) {
        ctx.patientGender = agencySlotsExtracted.extracted.patientGender;
        ctx.gender = agencySlotsExtracted.extracted.patientGender;
      }
      if (agencySlotsExtracted.extracted.gender && !ctx.gender) {
        ctx.gender = agencySlotsExtracted.extracted.gender;
        if (!ctx.patientGender) ctx.patientGender = agencySlotsExtracted.extracted.gender;
      }
      if (agencySlotsExtracted.extracted.patientCountry && !ctx.patientCountry) {
        ctx.patientCountry = agencySlotsExtracted.extracted.patientCountry;
      }
      if (agencySlotsExtracted.extracted.travelDate && !ctx.travelDate) {
        Object.assign(
          ctx,
          updateAgencyFieldWithProvenanceNow(
            ctx,
            "travelDate",
            agencySlotsExtracted.extracted.travelDate,
            { source: "llm_extracted", confidence: "medium", note: "slot_travel" }
          ).state
        );
      }
    }
    if (agencySlotsExtracted.extracted.city && !ctx.lastLocation) {
      ctx.lastLocation = agencySlotsExtracted.extracted.district
        ? `${agencySlotsExtracted.extracted.city} / ${agencySlotsExtracted.extracted.district}`
        : agencySlotsExtracted.extracted.city;
    }

    if (isFeelinHealthy) {
      // Persist city / side from the current (or replayed) treatment request without
      // inventing Istanbul when neither was mentioned.
      const incomingText = `${finalMessage || message || ""} ${ctx.pendingHealthRequest || ""} ${agencySlotsExtracted.extracted.city || ""} ${agencySlotsExtracted.extracted.district || ""}`;
      const sideRes = resolveIstanbulSideFromText(incomingText);
      // Only adopt a newly mentioned city. Never overwrite an explicit selection.
      if (sideRes.city && !ctx.selectedCity) {
        ctx.selectedCity = sideRes.city;
        if (!ctx.lastLocation || !resolveCityAndSide(ctx.lastLocation).city) {
          ctx.lastLocation = getCityDisplayName(sideRes.city, agencyData.defaultLanguage || "tr");
        }
      }
      if (sideRes.side === "european" || sideRes.side === "anatolian") {
        const wasSideGuidance =
          ctx.pendingSideGuidance === true || getAgencyIstanbulSide(ctx) === "unsure";
        ctx.istanbul_side = sideRes.side;
        ctx.istanbul_side_source = sideRes.source;
        ctx.selectedCity = "istanbul";
        ctx.locationSelectionConfirmed = true;
        ctx.sideSelectionConfirmed = true;
        ctx.lastLocation = sideRes.side === "anatolian" ? "İstanbul Anadolu Yakası" : "İstanbul Avrupa Yakası";
        delete ctx.pendingSideClarification;
        delete ctx.pendingSideGuidance;
        if (wasSideGuidance) {
          (ctx as any).__sideGuidanceReply = getSideGuidancePrompt(
            sideRes.cueName || sideRes.side,
            agencyData.defaultLanguage || "tr"
          );
          (ctx as any).__forceClinicMatching = true;
        }
      }
    }


    // Handle user affirmative / "değerlendirelim" after empty-match offer → city card (never LLM loop).
    if (
      isFeelinHealthy &&
      (ctx.pendingLocationExpansion || ctx.lastEmptyMatchKey || ctx.pendingCitySelection)
    ) {
      const msg = finalMessage || message || "";
      const explicitSide = resolveIstanbulSideFromText(msg);
      const hasExplicitLocation =
        Boolean(explicitSide.city) ||
        explicitSide.side === "european" ||
        explicitSide.side === "anatolian";

      if (hasExplicitLocation) {
        if (explicitSide.city) {
          ctx.selectedCity = explicitSide.city;
          ctx.locationSelectionConfirmed = true;
          ctx.lastLocation = getCityDisplayName(explicitSide.city, agencyData.defaultLanguage || "tr");
        }
        if (explicitSide.side === "european" || explicitSide.side === "anatolian") {
          ctx.istanbul_side = explicitSide.side;
          ctx.istanbul_side_source = explicitSide.source;
          ctx.selectedCity = "istanbul";
          ctx.locationSelectionConfirmed = true;
          ctx.sideSelectionConfirmed = true;
          ctx.lastLocation =
            explicitSide.side === "anatolian" ? "İstanbul Anadolu Yakası" : "İstanbul Avrupa Yakası";
          delete ctx.pendingSideClarification;
          delete ctx.pendingSideGuidance;
        }
        delete ctx.pendingLocationExpansion;
        delete ctx.pendingLocationExpansionTarget;
        delete ctx.pendingLocationBranch;
        delete ctx.lastEmptyMatchKey;
        delete ctx.pendingCitySelection;
        (ctx as any).__forceClinicMatching = true;
      } else if (isLocationExpansionAffirmative(msg)) {
        const branchKey = String(
          normalizeTreatmentBranch(getAgencyTreatmentContext(ctx).category || "") ||
            getAgencyTreatmentContext(ctx).category ||
            ""
        );
        const escalation = buildEmptyMatchCityEscalation({
          locale: conversationLocale,
          branchKey,
          availableClinics: [],
          sessionContext: ctx,
          // Patient explicitly agreed to look at other locations.
          allowLocationReset: true,
        });
        if (escalation) {
          Object.assign(ctx, escalation.sessionContext);
          return jsonResponse(
            {
              reply: escalation.reply,
              type: escalation.type,
              citySelectionCard: escalation.citySelectionCard,
              sessionContext: ctx,
              showClinicCards: false,
              shouldCreateNewLead: false,
              shouldUpdateLead: false,
            },
            { headers: CORS }
          );
        }
        // No city options — clear pending so we don't soft-loop.
        delete ctx.pendingLocationExpansion;
        delete ctx.pendingLocationExpansionTarget;
        delete ctx.pendingLocationBranch;
        (ctx as any).__forceClinicMatching = true;
      }
    } else if (ctx.pendingLocationExpansion) {
      // Non-FH agencies: keep prior affirmative → target apply behavior.
      const msg = finalMessage || message || "";
      if (isLocationExpansionAffirmative(msg)) {
        const target = ctx.pendingLocationExpansionTarget;
        if (target) {
          ctx.lastLocation = target;
          const resolved = resolveCityAndSide(target);
          if (resolved.city) ctx.selectedCity = resolved.city;
          if (resolved.side === "european" || resolved.side === "anatolian") {
            ctx.istanbul_side = resolved.side;
            ctx.istanbul_side_source = "explicit_text";
            ctx.sideSelectionConfirmed = true;
          }
          ctx.locationSelectionConfirmed = Boolean(resolved.city);
        }
        delete ctx.pendingLocationExpansion;
        delete ctx.pendingLocationExpansionTarget;
        delete ctx.pendingLocationBranch;
        (ctx as any).__forceClinicMatching = true;
      }
    }

    // ── STEP 1: GREETING DETECTION (P0 GREETING HANDLER) ──
    const rawMsg = (finalMessage || message || "").trim();
    const hasHealthKeyword = /\b(implant|diş|dis|zirkonyum|zirconium|kaplama|saç|sac|ekim|estetik|burun|rinoplasti|rhinoplasty|botoks|dolgu|liposuction|meme|bbl|obezite|tüp bebek|tup bebek|tüp|ivf|tedavi|doktor|hekim|klinik|operasyon|ameliyat|bariatrik|veneers|crowns|dental|hair|aesthetic|surgery|treatment|check-up|checkup|göz|lasik|katarakt|eye|fertility|fiyat|ucret|ücret|cost|price|randevu|appointment)\b/i.test(rawMsg);
    const hasPersonalSlotData = Boolean(
      agencySlotsExtracted.extracted.treatment ||
      agencySlotsExtracted.extracted.fullName ||
      agencySlotsExtracted.extracted.firstName ||
      agencySlotsExtracted.extracted.phone ||
      agencySlotsExtracted.extracted.email ||
      agencySlotsExtracted.extracted.patientAge ||
      agencySlotsExtracted.extracted.age ||
      agencySlotsExtracted.extracted.patientGender ||
      agencySlotsExtracted.extracted.gender
    );

    const isPureGreeting = (
      agencyIntentResult.intent === "greeting" ||
      /^(merhaba|merhabalar|selam|selamlar|günaydın|gunaydin|iyi günler|iyi gunler|iyi akşamlar|iyi aksamlar|iyi sabahlar|selamün aleyküm|selamun aleykum|sa|slm|hello|hi|hey|good morning|good afternoon|good evening|howdy|greetings)[!.,\s👋✨]*$/i.test(rawMsg)
    ) && !hasHealthKeyword && !hasPersonalSlotData;

    if (isPureGreeting) {
      const isEn = /^(hello|hi|hey|good morning|good afternoon|good evening|howdy|greetings)/i.test(rawMsg) ||
        (conversationLocale !== "tr" && !/^(merhaba|selam|günaydın|gunaydin|iyi)/i.test(rawMsg));

      // Load Prompt Studio greetings from aiConfig/main (not the agency root doc).
      const cacheKeyAiConfigEarly = `agency-aiConfig:${agencyId}`;
      let greetingAiConfig = getCached<any>(cacheKeyAiConfigEarly);
      if (!greetingAiConfig && adminDb) {
        try {
          const aiSnap = await adminDb.collection("agencies").doc(agencyId).collection("aiConfig").doc("main").get();
          greetingAiConfig = aiSnap.exists ? aiSnap.data() : null;
          setCached(cacheKeyAiConfigEarly, greetingAiConfig);
        } catch {
          greetingAiConfig = null;
        }
      }

      const greetingReply = isEn
        ? (greetingAiConfig?.greetingMessageEN || "Hello! How can I help you today? What treatment or clinic information are you looking for?")
        : (greetingAiConfig?.greetingMessageTR || "Merhaba! Size nasıl yardımcı olabilirim? Hangi tedavi veya klinik hakkında bilgi almak istersiniz?");
      
      return jsonResponse({
        reply: greetingReply,
        type: "text",
        sessionContext: ctx,
        showClinicCards: false
      }, { headers: CORS });
    }

    // ── STEP 2 & 3: HEALTH INTENT DETECTION & KVKK CONSENT GATING ──
    const privacySettings = {
      enabled: isFeelinHealthy ? true : (agencyData.privacySettings?.enabled !== false),
      requiredBeforePersonalData: isFeelinHealthy ? true : (agencyData.privacySettings?.requiredBeforePersonalData !== false),
      mode: agencyData.privacySettings?.mode || "kvkk",
      version: agencyData.privacySettings?.version || "v1.0",
      consentTextTr: isFeelinHealthy
        ? "Kriterlerinize uyan klinikleri listeleyebilmemiz ve talebinizi değerlendirebilmemiz için paylaşacağınız kişisel ve sağlıkla ilgili verileri işlememize yönelik onayınıza ihtiyaç duyuyoruz. Aydınlatma metnini inceleyerek devam edebilirsiniz."
        : (agencyData.privacySettings?.consentTextTr || "Kriterlerinize uyan klinikleri listeleyebilmemiz..."),
      consentTextEn: isFeelinHealthy
        ? "To list clinics that match your criteria and evaluate your request, we need your consent to process the personal and health-related information you provide. You can review the privacy notice before continuing."
        : (agencyData.privacySettings?.consentTextEn || "We need your consent..."),
      noticeUrlTr: isFeelinHealthy ? "https://www.feelinhealthy.com/kvkk" : (agencyData.privacySettings?.noticeUrlTr || "https://www.feelinhealthy.com/kvkk"),
      noticeUrlEn: isFeelinHealthy ? "https://www.feelinhealthy.com/kvkk" : (agencyData.privacySettings?.noticeUrlEn || "https://www.feelinhealthy.com/kvkk"),
    };

    const isHealthOrTreatmentRequest = Boolean(
      hasHealthKeyword ||
      hasPersonalSlotData ||
      agencySlotsExtracted.extracted.treatment ||
      getAgencyTreatmentContext(ctx).category ||
      agencyIntentResult.intent === "treatment_information" ||
      agencyIntentResult.intent === "pricing_request" ||
      agencyIntentResult.intent === "doctor_information" ||
      agencyIntentResult.intent === "clinic_recommendation" ||
      agencyIntentResult.intent === "clinic_information" ||
      agencyIntentResult.intent === "quote_request" ||
      isFeelinHealthy
    );

    if (isHealthOrTreatmentRequest && privacySettings.enabled && privacySettings.requiredBeforePersonalData) {
      // Persistence and PII progression require DB-verified consent — session flag is UI-only.
      const sessionDeclined = ctx.quoteConsent === false;
      const hasConsent = await requireAcceptedAgencyConsent(
        agencyId,
        ctx.sessionId!,
        privacySettings.version
      );
      if (hasConsent) {
        ctx.quoteConsent = true;
      } else if (ctx.quoteConsent === true) {
        // Forged/stale session accept without DB record — clear flag; do not treat as decline.
        delete ctx.quoteConsent;
      }
      if (!hasConsent) {
        const isEn = conversationLocale !== "tr";
        if (sessionDeclined) {
          return jsonResponse({
            reply: isEn
              ? "Since you declined the privacy consent, I cannot process personal or health data. I can only assist with general information."
              : "Daha önce onay vermediğiniz için kişiselleştirilmiş işlem yapamıyoruz. Genel konularda yardımcı olabilirim.",
            type: "text",
            sessionContext: ctx,
            showClinicCards: false
          }, { headers: CORS });
        }

        // Save original health request — never overwrite with a city/side card action.
        if (!structuredLocationAction) {
          ctx.pendingUserMessage = finalMessage || message;
          ctx.pendingHealthRequest = finalMessage || message;
        }
        // Persist minimum treatment intent before consent so it survives KVKK.
        Object.assign(ctx, ensureTreatmentFromPending(ctx, finalMessage || message));
        const consentLang = conversationLocale;
        const structuredData = getStructuredConsentData(agencyData, consentLang);
        const noticeUrl = isFeelinHealthy ? "https://www.feelinhealthy.com/kvkk" : (structuredData.privacyNoticeUrl || "https://www.feelinhealthy.com/kvkk");
        return jsonResponse({
          reply: structuredData.rawFallbackText || (consentLang === "tr" ? privacySettings.consentTextTr : privacySettings.consentTextEn),
          type: "consent_request",
          privacyNoticeUrl: noticeUrl,
          privacyNoticeLabel: structuredData.privacyNoticeLabel || "Aydınlatma metnini",
          consentStructured: {
            consentTextBeforeLink: structuredData.consentTextBeforeLink || "Kriterlerinize uyan klinikleri listeleyebilmemiz ve talebinizi değerlendirebilmemiz için paylaşacağınız kişisel ve sağlıkla ilgili verileri işlememize yönelik onayınıza ihtiyaç duyuyoruz. ",
            privacyNoticeLabel: structuredData.privacyNoticeLabel || "Aydınlatma metnini",
            privacyNoticeUrl: noticeUrl,
            consentTextAfterLink: structuredData.consentTextAfterLink || " inceleyerek devam edebilirsiniz."
          },
          consentVersion: privacySettings.version,
          sessionContext: ctx,
          showClinicCards: false
        }, { headers: CORS });
      }
    }

    if (isFeelinHealthy && isMedicalAdviceQuestion(finalMessage || message)) {
      return jsonResponse({
        reply: medicalAdviceHandoffReply(conversationLocale),
        type: "text",
        sessionContext: ctx,
        showClinicCards: false,
        handoffAvailable: true,
        contactEmail: agencyData.contactEmail || null,
        whatsapp: agencyData.whatsapp || agencyData.settings?.whatsapp || null,
      }, { headers: CORS });
    }

    if ((agencyIntentResult.intent as string) === "emergency") {
      return NextResponse.json({
        responseType: "chat_message",
        reply: formatEmergencyResponse(null, agencyData.defaultLanguage || "tr"),
        sessionContext: serializeAgencySessionState(ctx)
      }, { headers: CORS });
    }

    if (
      !structuredLocationAction &&
      agencyIntentResult.clarificationNeeded &&
      agencyIntentResult.clarificationPrompt
    ) {
      return NextResponse.json({
        responseType: "chat_message",
        reply: agencyIntentResult.clarificationPrompt,
        quickReplies: agencyIntentResult.suggestedOptions || [],
        sessionContext: serializeAgencySessionState(ctx)
      }, { headers: CORS });
    }

    const perfStart = performance.now();

    const cacheKeyClinics = `agency-clinics:${agencyId}`;
    let allClinics = getCached<any[]>(cacheKeyClinics);
    if (!allClinics) {
      if (adminDb) {
        const clinicSnap = await adminDb.collection("agencies").doc(agencyId)
          .collection("clinics").orderBy("priority", "asc").get();
        allClinics = clinicSnap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .filter((c: any) => c.status === "active");
      } else {
        allClinics = [];
      }
      setCached(cacheKeyClinics, allClinics);
    }
    const fullAgencyClinics = [...(allClinics || [])];

    // Agency-managed recommendation rules (AI Eşleştirme). TTL via agencyCache (3 min);
    // clearAgencyCache invalidates on portal save.
    const cacheKeyMatchingRules = `agency-matchingRules:${agencyId}`;
    let agencyMatchingRules = getCached<AgencyMatchingRule[]>(cacheKeyMatchingRules);
    if (!agencyMatchingRules) {
      if (adminDb) {
        try {
          const rulesSnap = await adminDb
            .collection("agencies")
            .doc(agencyId)
            .collection("matchingRules")
            .get();
          agencyMatchingRules = rulesSnap.docs.map((d) => {
            const data = d.data() || {};
            return {
              id: d.id,
              agencyId,
              treatmentBranch: String(data.treatmentBranch || ""),
              city: String(data.city || ""),
              side: (data.side || "any") as AgencyMatchingRule["side"],
              clinicIds: Array.isArray(data.clinicIds) ? data.clinicIds.map(String) : [],
              enabled: data.enabled !== false,
              schemaVersion: Number(data.schemaVersion || 1),
              source: String(data.source || ""),
              updatedAt: data.updatedAt,
              updatedBy: data.updatedBy ?? null,
              createdAt: data.createdAt,
            } satisfies AgencyMatchingRule;
          });
        } catch (rulesErr) {
          console.warn("[matching-chat] matchingRules load failed; using legacy curated fallback:", rulesErr);
          agencyMatchingRules = [];
        }
      } else {
        agencyMatchingRules = [];
      }
      setCached(cacheKeyMatchingRules, agencyMatchingRules, 30 * 1000);
    }

    // ── FeelinHealthy authoritative state machine (pre-LLM) ──
    // Every FH request resolves next action here before the model can invent stage order.
    if (isFeelinHealthy) {
      // Align session flag with persisted consent so the machine always sees acceptance.
      if (ctx.quoteConsent !== true) {
        const persistedConsent = await requireAcceptedAgencyConsent(
          agencyId,
          ctx.sessionId!,
          privacySettings.version
        );
        if (persistedConsent) ctx.quoteConsent = true;
      }

      const fhStateEarly = deriveFeelinHealthyState(ctx);
      if (fhStateEarly.consentStatus === "accepted") {
        const gateLang = conversationLocale;
        const userMsgForOrch = finalMessage || message;

        // Explicit post-quote change / new search must unlock matching BEFORE
        // nextAction resolution — otherwise the machine stays on {kind:"quote"}.
        const earlyPostQuoteAssist = shouldRouteAsPostQuoteAssistance({
          sessionContext: ctx,
          message: userMsgForOrch,
          isStructuredAction: structuredLocationAction,
        });
        if (
          !structuredLocationAction &&
          !earlyPostQuoteAssist &&
          isAgencyQuoteCompletedSession(ctx) &&
          isAgencyExplicitMatchingChangeRequest(userMsgForOrch) &&
          ctx.postQuoteRematchRequested !== true
        ) {
          const locHint = resolveIstanbulSideFromText(userMsgForOrch || "");
          Object.assign(
            ctx,
            beginPostQuoteRematch(ctx, {
              nextCity: locHint.city,
              nextSide:
                locHint.side === "european" || locHint.side === "anatolian"
                  ? locHint.side
                  : null,
              clearCity: !locHint.city,
            })
          );
          if (locHint.city) {
            ctx.lastLocation = getCityDisplayName(locHint.city, gateLang);
          }
          (ctx as any).__forceClinicMatching = true;
        }

        const nextAction = resolveNextConversationAction(ctx, {
          availableClinics: fullAgencyClinics,
          locale: gateLang,
          isStructuredAction: structuredLocationAction,
          promptContext: ctx,
        });
        ctx.conversationStage = deriveFeelinHealthyState(ctx).stage;
        ctx.stateVersion = (Number(ctx.stateVersion) || 0) + 1;

        const turn = classifyAgencyConversationTurn({
          message: userMsgForOrch,
          sessionContext: ctx,
          stage: ctx.conversationStage,
          nextAction,
        });

        // An informational question is answered on this turn; matching, city reset
        // and lead/quote side effects wait for an explicit transactional turn.
        const deferMatchingForInformation = shouldDeferMatchingForInformation({
          turnKind: turn.kind,
          message: userMsgForOrch,
          isStructuredAction: structuredLocationAction,
        });
        const postQuoteAssistance = shouldRouteAsPostQuoteAssistance({
          sessionContext: ctx,
          message: userMsgForOrch,
          isStructuredAction: structuredLocationAction,
        });

        if (deferMatchingForInformation || postQuoteAssistance) {
          (ctx as any).__informationalDigression = true;
          delete (ctx as any).__forceClinicMatching;
        }
        if (turn.kind === "intake_answer") {
          (ctx as any).__intakeSlotTurn = true;
        }

        // Continue phrases clear pause and resume the pending workflow.
        if (turn.shouldResumeWorkflow) {
          Object.assign(
            ctx,
            applyAgencyWorkflowResume(
              ctx,
              (ctx.pausedConversationMode as any) || mapStageToConversationMode(ctx.conversationStage)
            )
          );
        }

        let quotePreamble: string | null = null;
        let appointmentPreamble: string | null = null;
        if (turn.needsQuotePreamble) {
          Object.assign(ctx, markQuoteFlowExplained(ctx));
          quotePreamble = getQuoteFlowPreamble(gateLang);
        } else if (turn.needsAppointmentPreamble) {
          Object.assign(ctx, markAppointmentFlowExplained(ctx));
          appointmentPreamble = getAppointmentFlowPreamble(gateLang);
        }

        if (isHardGateAction(nextAction)) {
          // Soft intake: let the model interpret natural / fuzzy answers when
          // SlotExtractor alone may miss them. Consent, city, side stay hard.
          const allowLlmIntakeAssist = shouldAllowLlmAssistForIntakeGate(
            nextAction,
            userMsgForOrch,
            { isReplayedTreatmentRequest }
          );
          const informationalInterrupt =
            canInterruptHardGateForInformation(nextAction) &&
            turn.kind === "informational_interruption";

          if (informationalInterrupt) {
            const pausePlan = buildAgencyWorkflowPausePlan({
              currentMode: mapStageToConversationMode(ctx.conversationStage || fhStateEarly.stage),
              message: userMsgForOrch,
              resumeIntakeGroup:
                nextAction.kind === "intake"
                  ? nextAction.group
                  : fhStateEarly.intake.currentGroup === "completed"
                    ? "completed"
                    : fhStateEarly.intake.currentGroup,
              resumePromptKey: nextAction.kind,
              pauseReason: turn.informationType || "informational_interruption",
            });
            Object.assign(ctx, applyAgencyWorkflowPause(ctx, pausePlan));

            // Information-only preference: pause personal-data asks; do not create lead/quote.
            if (
              turn.informationType === "information_only" ||
              isAgencyInformationOnlyPreference(userMsgForOrch)
            ) {
              Object.assign(ctx, markIntakeInformationOnly(ctx, true));
              const infoReply = getIntakePausedForInformationCopy(gateLang);
              return jsonResponse({
                reply: infoReply,
                type: "text",
                sessionContext: serializeAgencySessionState(ctx),
                showClinicCards: false,
                stage: ctx.conversationStage || fhStateEarly.stage,
                stateVersion: ctx.stateVersion,
              }, { headers: CORS });
            }
            // Fall through to LLM — do not advance intake via hard-gate return.
          } else if (ctx.intakeInformationOnly === true && nextAction.kind === "intake") {
            // Stay in information-only mode until the user continues.
            const pausedCopy = composeExplainBeforeAskIntakePrompt({
              context: ctx,
              locale: gateLang,
              variant: "information_only_paused",
            });
            Object.assign(ctx, applyIntakeExplainSessionPatch(ctx, pausedCopy.sessionPatch));
            return jsonResponse({
              reply: pausedCopy.prompt,
              type: "text",
              sessionContext: serializeAgencySessionState(ctx),
              showClinicCards: false,
              stage: fhStateEarly.stage,
              stateVersion: ctx.stateVersion,
            }, { headers: CORS });
          } else if (!allowLlmIntakeAssist) {
            const composed = buildComposedHardGatePayload({
              nextAction,
              sessionContext: ctx,
              locale: gateLang,
              quotePreamble,
              appointmentPreamble,
            });
            if (composed) {
              return jsonResponse({
                reply: composed.reply,
                type: composed.type,
                citySelectionCard: composed.citySelectionCard,
                sideClarificationCard: composed.sideClarificationCard,
                sessionContext: composed.sessionContext,
                showClinicCards: false,
                stage: composed.stage,
                stateVersion: composed.sessionContext.stateVersion,
              }, { headers: CORS });
            }
          } else if (quotePreamble || appointmentPreamble) {
            // Soft LLM path: stash one-time preamble for post-LLM compose.
            (ctx as any).__quoteFlowPreamble = quotePreamble;
            (ctx as any).__appointmentFlowPreamble = appointmentPreamble;
          }
        }
        // match_clinics / clinic_selection / selected_clinic continue into matching or LLM.
        if (nextAction.kind === "match_clinics" && !(ctx as any).__informationalDigression) {
          (ctx as any).__forceClinicMatching = true;
        }
      }
    }

    const prefilterStart = performance.now();
    // Seed default routing mode only when the guest has not chosen yet.
    // Overwriting every request made the selection panel buttons appear broken.
    if (!ctx.clinicSelectionMode) {
      ctx.clinicSelectionMode = matchingConfig?.routingMode || "manual";
    }
    ctx.showProfileLinks = showProfileLinks; // Instruct frontend to hide links if false
    
    // Apply Treatment Clinic Rules if available
    if (matchingConfig?.treatmentClinicRules && matchingConfig.treatmentClinicRules.length > 0 && getAgencyTreatmentContext(ctx).category) {
      const activeRule = matchingConfig.treatmentClinicRules.find((r: any) => r.treatmentCategory === getAgencyTreatmentContext(ctx).category);
      if (activeRule && activeRule.eligibleClinicIds && activeRule.eligibleClinicIds.length > 0) {
        allClinics = allClinics.filter((c: any) => activeRule.eligibleClinicIds.includes(c.id));
      }
    }
    // Truncate candidates to max 10 to avoid sending 35 clinics to the prompt
    if (allClinics && allClinics.length > 10) {
      allClinics = allClinics.slice(0, 10);
    }
    clinicPrefilterMs = performance.now() - prefilterStart;

    const ctxLoadStart = performance.now();
    
    // Load Pricing
    const cacheKeyPricing = `agency-pricing:${agencyId}`;
    let allPricing = getCached<any[]>(cacheKeyPricing);
    
    // Load KB
    const cacheKeyKb = `agency-kb:${agencyId}`;
    let allKbRecords = getCached<any[]>(cacheKeyKb);

    // Load Doctors
    const cacheKeyDoctors = `agency-doctors:${agencyId}`;
    let allDoctors = getCached<any[]>(cacheKeyDoctors);

    // Load Agency AI Config
    const cacheKeyAiConfig = `agency-aiConfig:${agencyId}`;
    let agencyAiConfig = getCached<any>(cacheKeyAiConfig);
    
    // Load Agency KB
    const cacheKeyAgencyKb = `agency-kb-main:${agencyId}`;
    let agencyKbRecords = getCached<any[]>(cacheKeyAgencyKb);

    if (adminDb && (!allPricing || !allKbRecords || !allDoctors || !agencyAiConfig || !agencyKbRecords)) {
      const [aiSnap, agKbSnap] = await Promise.all([
        adminDb.collection("agencies").doc(agencyId).collection("aiConfig").doc("main").get(),
        adminDb.collection("knowledge_documents").where("tenantId", "==", agencyId).where("ownerType", "==", "agency").get()
      ]);

      agencyAiConfig = aiSnap.exists ? aiSnap.data() : null;
      setCached(cacheKeyAiConfig, agencyAiConfig);

      agencyKbRecords = [];
      agKbSnap.forEach((d) => {
        if (d.data().status === "active") {
          agencyKbRecords!.push({ id: d.id, ...d.data() });
        }
      });
      setCached(cacheKeyAgencyKb, agencyKbRecords);

      // Now parallelize clinic-specific reads for ALL active clinics in the agency, so we can cache them globally for this agency
      let allActiveClinics = getCached<any[]>(cacheKeyClinics);
      if (!allActiveClinics) {
         const fullClinicSnap = await adminDb.collection("agencies").doc(agencyId).collection("clinics").orderBy("priority", "asc").get();
         allActiveClinics = fullClinicSnap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((c: any) => c.status === "active");
         setCached(cacheKeyClinics, allActiveClinics);
      }

      const pricingPromises = allActiveClinics.map((c) => adminDb!.collection("agencies").doc(agencyId).collection("clinics").doc(c.id).collection("pricing").get());
      const kbPromises = allActiveClinics.map((c) => adminDb!.collection("agencies").doc(agencyId).collection("clinics").doc(c.id).collection("knowledgeBase").get());
      const docPromises = allActiveClinics.map((c) => adminDb!.collection("agencies").doc(agencyId).collection("clinics").doc(c.id).collection("doctors").get());

      const [pricingResults, kbResults, docResults] = await Promise.all([
        Promise.all(pricingPromises),
        Promise.all(kbPromises),
        Promise.all(docPromises)
      ]);

      allPricing = [];
      allKbRecords = [];
      allDoctors = [];

      pricingResults.forEach((snap, idx) => {
        const c = allActiveClinics![idx];
        snap.docs.forEach(pDoc => {
          const p = pDoc.data();
          if (p.status !== "inactive") {
            allPricing!.push({
              id: pDoc.id,
              clinicId: c.id,
              clinicName: c.clinicName || "",
              treatmentName: p.treatmentName || "",
              subTreatmentName: p.subTreatmentName || p.treatmentName || "",
              priceGroup: p.priceGroup || null,
              priceMin: p.priceMin || 0,
              priceMax: p.priceMax || 0,
              currency: p.currency || "EUR",
              priceType: p.priceType || "average",
              duration: p.duration || null,
            });
          }
        });
      });

      kbResults.forEach((snap, idx) => {
        const c = allActiveClinics![idx];
        snap.docs.forEach(kDoc => {
          const kData = kDoc.data();
          if (kData.isActive !== false) {
            allKbRecords!.push({ id: kDoc.id, clinicId: c.id, ...kData });
          }
        });
      });

      docResults.forEach((snap, idx) => {
        const c = allActiveClinics![idx];
        snap.docs.forEach(dDoc => {
          const dData = dDoc.data();
          if (isDoctorActivelyListed(dData)) {
            allDoctors!.push({ id: dDoc.id, clinicId: c.id, ...dData });
          }
        });
      });

      setCached(cacheKeyPricing, allPricing);
      setCached(cacheKeyKb, allKbRecords);
      setCached(cacheKeyDoctors, allDoctors);
    }

    allPricing = allPricing || [];
    allKbRecords = allKbRecords || [];
    allDoctors = allDoctors || [];
    agencyKbRecords = agencyKbRecords || [];
    
    agencyContextLoadMs = performance.now() - ctxLoadStart;

    console.log(`[matching-chat] Agency: ${slug}, Cached/Loaded Pricing: ${allPricing.length}, KB Records: ${allKbRecords.length}`);

    // Filter pricing and KB to only include the prefiltered clinics (allClinics)
    const activeClinicIds = new Set(allClinics.map(c => c.id));
    const filteredPricing = allPricing.filter(p => activeClinicIds.has(p.clinicId));
    const filteredKbRecords = allKbRecords.filter(k => activeClinicIds.has(k.clinicId));

    const allSearchableRecords = [
      ...filteredKbRecords,
      ...agencyKbRecords.map(k => ({
        id: k.id,
        title: k.title,
        content: k.content,
        embeddingChunks: k.embeddingChunks || [],
        isAgency: true
      }))
    ];


    // HYBRID SEARCH FOR KNOWLEDGE BASE
    const { hybridSearch } = await import("@/lib/services/retrievalService");
    
    // Convert KB records for hybrid search
    const docsForSearch = allSearchableRecords.map(kb => ({
      id: kb.id,
      title: kb.title,
      content: kb.content,
      embeddingChunks: kb.embeddingChunks || []
    }));
    
    // We want a slightly broader search since it's an agency with multiple clinics
    let relevantKbRecords: any[] = [];
    if (message && message.trim().length > 0) {
      const topKbChunks = await hybridSearch(message, docsForSearch, "", 15);
      
      // Reconstruct kb records from the top chunks to match buildClinicContext expectations
      relevantKbRecords = topKbChunks.map(chunk => {
        const originalDoc = allKbRecords.find(k => k.id === chunk.doc_id);
        const originalAgDoc = agencyKbRecords.find(k => k.id === chunk.doc_id);
        
        return {
          id: chunk.doc_id,
          clinicId: originalDoc?.clinicId,
          category: originalAgDoc ? `AGENCY_${originalAgDoc.knowledgeType.toUpperCase()}` : "RAG_MATCH",
          title: chunk.title,
          content: chunk.text
        };
      });
    }

    /* ── 2. Build clinic context for OpenAI ── */
    const promptBuildStart = performance.now();
    const assistantRole = resolveAssistantRole(ctx);
    const coordinatorClinicId = getCoordinatorClinicId(ctx);
    const clinicsForPrompt =
      assistantRole === "clinic_coordinator" && coordinatorClinicId
        ? allClinics.filter((c: any) => String(c.id) === String(coordinatorClinicId))
        : allClinics;
    // Named clinic asked about may sit outside the truncated top-10 — pull from full pool.
    const namedClinicForFacts = resolveNamedConnectedClinic(
      finalMessage || message,
      fullAgencyClinics
    );
    let clinicsForGrounded =
      clinicsForPrompt.length > 0 ? clinicsForPrompt : allClinics;
    if (
      namedClinicForFacts &&
      !clinicsForGrounded.some((c: any) => String(c.id) === String(namedClinicForFacts.id))
    ) {
      clinicsForGrounded = [namedClinicForFacts, ...clinicsForGrounded].slice(0, 10);
    }
    if (
      assistantRole === "clinic_coordinator" &&
      coordinatorClinicId &&
      !clinicsForGrounded.some((c: any) => String(c.id) === String(coordinatorClinicId))
    ) {
      const selectedFull = fullAgencyClinics.find(
        (c: any) => String(c.id) === String(coordinatorClinicId)
      );
      if (selectedFull) clinicsForGrounded = [selectedFull];
    }
    const kbForPrompt =
      assistantRole === "clinic_coordinator" && coordinatorClinicId
        ? relevantKbRecords.filter(
            (k: any) => !k.clinicId || String(k.clinicId) === String(coordinatorClinicId)
          )
        : relevantKbRecords;
    const pricingForPrompt =
      assistantRole === "clinic_coordinator" && coordinatorClinicId
        ? filteredPricing.filter((p: any) => String(p.clinicId) === String(coordinatorClinicId))
        : filteredPricing;
    const promptLocale = conversationLocale;
    const groundedContext = buildAgencyGroundedContext({
      agencyId,
      agencyName: agencyData.name || "ClinicBridge",
      locale: promptLocale,
      assistantRole,
      selectedClinicId: coordinatorClinicId || ctx.selectedClinicId || null,
      userMessage: finalMessage || message,
      clinics: clinicsForGrounded.map((c: any) => ({
        id: c.id,
        clinicId: c.id,
        clinicName: c.clinicName,
        clinicSlug: c.clinicSlug,
        status: c.status,
        overview: resolveClinicNarrativeText(c),
        summary: c.summary,
        description: c.description,
        longDescription: c.longDescription,
        shortDescription: c.shortDescription,
        doctorCount: c.doctorCount,
        accreditation: c.accreditation,
        treatmentCategories: c.treatmentCategories || c.treatments,
        treatments: c.subTreatments || c.treatments,
        location: c.location,
        supportedLanguages: c.supportedLanguages,
      })),
      doctors: (allDoctors || []).map((d: any) => ({
        id: d.id,
        clinicId: d.clinicId,
        fullName: resolveDoctorFullName(d),
        name: resolveDoctorFullName(d),
        title: d.title || d.specialty,
        specialties: resolveDoctorSpecialtyList(d),
        specialty: d.specialty,
        expertiseAreas: Array.isArray(d.expertiseAreas) ? d.expertiseAreas : [],
        languages: d.languages || d.supportedLanguages,
        isActive: isDoctorActivelyListed(d),
        isPublic: d.showOnPublicProfile !== false && d.isPublic !== false,
      })),
      pricing: pricingForPrompt.map((p: any) => ({
        id: p.id,
        clinicId: p.clinicId,
        treatmentName: p.treatmentName,
        subTreatmentName: p.subTreatmentName,
        priceMin: p.priceMin,
        priceMax: p.priceMax,
        currency: p.currency,
        isActive: p.isActive,
      })),
      clinicKnowledge: kbForPrompt.map((k: any) => ({
        id: k.id,
        clinicId: k.clinicId,
        title: k.title,
        content: k.content,
        isActive: k.isActive,
      })),
      agencyKnowledge:
        assistantRole === "clinic_coordinator"
          ? []
          : (agencyKbRecords || []).map((k: any) => ({
              id: k.id,
              clinicId: k.clinicId,
              title: k.title,
              content: k.content,
              isActive: k.isActive !== false,
              ownerType: "agency",
            })),
      showPriceRange,
      maxClinics: Math.min(10, maxClinics || 10),
    });
    const detailedClinicContext = buildClinicContext(
      clinicsForGrounded,
      pricingForPrompt,
      kbForPrompt,
      [],
      assistantRole === "clinic_coordinator" ? [] : agencyKbRecords,
      showPriceRange
    );
    const clinicContext = `${groundedContext.contextText}\n\n---\n\n${detailedClinicContext}`;
    promptBuildMs = performance.now() - promptBuildStart;

    /* ── 3. Build session context hint ── */
    let contextHint = `\nMEVCUT KONUŞMA DURUMU (SESSION CONTEXT):
- assistantRole: ${assistantRole}
- Aşama (leadStage): ${ctx.leadStage || "discovery"}
- Seçilen Klinik (selectedClinicName): ${ctx.selectedClinicName || "Yok"}
- Toplanan Bilgiler:
  * Ad Soyad: ${ctx.patientName || "Yok"}
  * E-posta: ${ctx.patientEmail ? `${ctx.patientEmail.substring(0,2)}***@... (${ctx.patientEmailStatus})` : "Yok"}
  * Telefon: ${ctx.patientPhone || "Yok"}
  * Ülke: ${ctx.patientCountry || "Yok"}
  * Yaş: ${ctx.patientAge || "Yok"}
  * Cinsiyet: ${ctx.patientGender || "Yok"}
  * KVKK/GDPR Onayı: ${ctx.quoteConsent ? "Evet" : "Yok"}
- Klinik Seçimi (clinicSelectionMode): ${ctx.clinicSelectionMode || "Yok"} (Status: ${ctx.clinicSelectionStatus || "not_started"})
- Seçili Klinik ID'leri: ${getAgencySelectedClinicIds(ctx).join(", ") || "Yok"} (Toplam ${getAgencySelectedClinicIds(ctx).length} / Maks ${maxClinics})
- İlgi Alanı: Tedavi: ${getAgencyTreatmentContext(ctx).category || "Bilinmiyor"}, Alt Tedavi: ${getAgencyTreatmentContext(ctx).subcategory || "Bilinmiyor"}, Lokasyon: ${ctx.lastLocation || "Bilinmiyor"}
`;
    if (ctx.lastFocusedClinicName) {
      contextHint += `- En son incelenen klinik: "${ctx.lastFocusedClinicName}" (ID: ${ctx.lastFocusedClinicId}).\n`;
    }
    if (ctx.workflowPaused) {
      contextHint += `- workflowPaused: true (pauseReason: ${ctx.pauseReason || "informational_interruption"}). Answer the user's latest question fully using verified grounded context above, then add ONE soft resume line. Do not restart intake, do not invent doctors/prices, and do not advance city/side/consent.\n`;
      if (ctx.lastAnsweredUserQuestion) {
        contextHint += `- lastUserQuestion: "${ctx.lastAnsweredUserQuestion}"\n`;
      }
      if (ctx.resumeIntakeGroup) {
        contextHint += `- resumeIntakeGroup: ${ctx.resumeIntakeGroup}\n`;
      }
    }
    if (groundedContext.framing === "network") {
      contextHint += `- groundingFraming: network — describe offerings as what our connected network includes.\n`;
    } else if (groundedContext.framing === "named_clinic") {
      contextHint += `- groundingFraming: named_clinic (${groundedContext.namedClinicId}) — answer only for that connected clinic.\n`;
    } else if (groundedContext.framing === "selected_clinic") {
      contextHint += `- groundingFraming: selected_clinic — answer only for the selected clinic coordinator context.\n`;
    }

    /* ── 4. OpenAI Call: Intent Extraction + Response ── */
    const assistantPolicy = compileAssistantPolicy({
      agencyId,
      agencySlug: slug,
      aiConfig: agencyAiConfig,
      matchingConfig: {
        maxClinicsToShow: maxClinics,
        showPriceRange,
      },
      sessionContext: ctx,
      privacyNoticeUrl: isFeelinHealthy ? "https://www.feelinhealthy.com/kvkk" : undefined,
    });
    logPolicyConflicts(assistantPolicy);

    let systemPrompt: string;
    if (assistantRole === "clinic_coordinator" && coordinatorClinicId) {
      const selectedClinic =
        clinicsForPrompt[0] ||
        allClinics.find((c: any) => String(c.id) === String(coordinatorClinicId));
      systemPrompt = buildClinicCoordinatorSystemPrompt({
        assistantName: assistantPolicy.communicationStyle.assistantName,
        agencyName: isFeelinHealthy ? "FeelinHealthy" : agencyData.name || "ClinicBridge",
        tone: assistantPolicy.communicationStyle.tone,
        customPrompt: assistantPolicy.customPrompt,
        selectedClinicId: String(coordinatorClinicId),
        selectedClinicName: String(
          ctx.selectedClinicName || selectedClinic?.clinicName || ctx.lastFocusedClinicName || "Selected clinic"
        ),
        selectedTreatment: getAgencyTreatmentContext(ctx).category || null,
        selectedCity: getAgencySelectedCity(ctx) || null,
        selectedIstanbulSide: getAgencyIstanbulSide(ctx) || null,
        patientProfileSummary: buildPatientProfileSummary(ctx),
        clinicKnowledge: clinicContext,
        communicationRules: assistantPolicy.communicationStyle.responseRules,
        forbiddenClaims: assistantPolicy.communicationStyle.forbiddenClaims,
        languageMode: assistantPolicy.languagePolicy.mode,
        conversationLanguage: conversationLocale,
      });
    } else {
      const requiredNextAction = ctx.workflowPaused
        ? "workflowPaused=true: Answer the user's latest informational question first using verified grounded context. Then one soft resume cue. Do not collect the next intake field in this turn unless the user is clearly answering intake. Never invent doctors, prices, or clinic capabilities."
        : assistantPolicy.conversationState.treatmentKnown
        ? "Tedavi biliniyor; tedavi sorusunu tekrarlama. Backend intake/lokasyon state’ine uy."
        : "Backend state sıradaki adımı belirler. Toplanmış alanları tekrar sorma.";
      systemPrompt = buildAuthoritativeSystemPrompt({
        policy: assistantPolicy,
        clinicContext,
        contextHint,
        requiredNextAction,
        conversationLanguage: conversationLocale,
      });
    }

    console.log(
      `[matching-chat] role=${assistantRole} promptChars=${estimatePromptSize(systemPrompt)} clinicsInContext=${clinicsForPrompt.length}`
    );

    // --- Context Tracking ---
    const totalClinicsLoaded = allClinics.length;
    const totalKbLoaded = relevantKbRecords.length;
    console.log(`[matching-chat] Generating response. Clinics loaded: ${totalClinicsLoaded}, KB Records: ${totalKbLoaded}`);
    if (totalClinicsLoaded > 15 || totalKbLoaded > 30) {
      console.warn(`[matching-chat] [ALERT] Context length potentially large (Clinics: ${totalClinicsLoaded}, KB: ${totalKbLoaded})`);
    }

    const aiStart = performance.now();
    
    let parsed: any;

    // Deterministic clinic facts (doctor count / expertise / doctor list) — never invent.
    const clinicFactKind = detectClinicFactKind(finalMessage || message);
    const factClinicCandidate =
      resolveNamedConnectedClinic(finalMessage || message, fullAgencyClinics) ||
      (coordinatorClinicId
        ? fullAgencyClinics.find((c: any) => String(c.id) === String(coordinatorClinicId))
        : null) ||
      (ctx.lastFocusedClinicId
        ? fullAgencyClinics.find((c: any) => String(c.id) === String(ctx.lastFocusedClinicId))
        : null) ||
      (ctx.lastFocusedClinicName
        ? resolveNamedConnectedClinic(String(ctx.lastFocusedClinicName), fullAgencyClinics)
        : null);

    if (
      clinicFactKind &&
      factClinicCandidate &&
      (clinicFactKind === "doctor_count" ||
        clinicFactKind === "doctor_list" ||
        clinicFactKind === "expertise")
    ) {
      const factLang = conversationLocale;
      const clinicDocs = (allDoctors || []).filter(
        (d: any) => String(d.clinicId) === String(factClinicCandidate.id)
      );
      const countInfo = resolveVerifiedDoctorCount(factClinicCandidate, clinicDocs);
      const treatmentHint =
        getAgencyTreatmentContext(ctx).category ||
        agencySlotsExtracted.extracted.treatment ||
        null;
      const fact = buildVerifiedClinicFactReply({
        kind: clinicFactKind,
        locale: factLang,
        clinicName: factClinicCandidate.clinicName || factClinicCandidate.displayNameTr || "Clinic",
        doctorCount: countInfo,
        doctors: clinicDocs.map((d: any) => ({
          name: resolveDoctorFullName(d),
          specialties: resolveDoctorSpecialtyList(d),
        })),
        offersTreatment: clinicOffersTreatmentCategory(factClinicCandidate, treatmentHint),
        explicitSpecialization: clinicHasExplicitSpecialization(
          factClinicCandidate,
          treatmentHint
        ),
        treatmentLabel: treatmentHint,
      });

      const factCtx = { ...ctx };
      factCtx.lastFocusedClinicId = factClinicCandidate.id;
      factCtx.lastFocusedClinicName =
        factClinicCandidate.clinicName || factCtx.lastFocusedClinicName;

      return jsonResponse(
        {
          reply: fact.reply,
          type:
            clinicFactKind === "doctor_count" || clinicFactKind === "doctor_list"
              ? "doctor_answer"
              : "clinic_answer",
          sessionContext: serializeAgencySessionState(factCtx),
          showClinicCards: false,
          shouldCreateNewLead: false,
          shouldUpdateLead: false,
        },
        { headers: CORS }
      );
    }

    // Structured city/side actions that are ready for matching must never call the LLM.
    // LLM parse failures previously rediscovered Group 1 after side selection (P0).
    const skipLlmForDeterministicMatch =
      isFeelinHealthy &&
      Boolean((ctx as any).__forceClinicMatching) &&
      (structuredLocationAction || Boolean(getAgencyTreatmentContext(ctx).category && getAgencySelectedCity(ctx)));

    if (skipLlmForDeterministicMatch) {
      const isEn = conversationLocale !== "tr";
      parsed = {
        intent: "clinic_recommendation",
        language: conversationLocale,
        treatmentCategory: getAgencyTreatmentContext(ctx).category,
        location: getAgencySelectedCity(ctx) || ctx.lastLocation,
        showClinicCards: true,
        shouldCreateLead: false,
        needsFollowUp: false,
        replyText: "",
        missingLeadField: null,
      };
      openAiTotalMs = 0;
      responseParseMs = 0;
    } else if (!process.env.OPENAI_API_KEY) {
      console.warn("[matching-chat] OPENAI_API_KEY is not configured. Running in deterministic intake mode.");
      const trBranch = agencySlotsExtracted.extracted.treatment || getAgencyTreatmentContext(ctx).category || undefined;
      const trLoc = getAgencySelectedCity(ctx) || agencySlotsExtracted.extracted.city || ctx.lastLocation || undefined;
      const isEn = conversationLocale !== "tr";
      parsed = {
        intent: "clinic_recommendation",
        language: conversationLocale,
        treatmentCategory: trBranch,
        location: trLoc,
        showClinicCards: false,
        replyText: isFeelinHealthy
          ? ""
          : isEn
            ? "Thanks — I’ll continue with the next details we need."
            : "Teşekkürler — ihtiyacımız olan sonraki bilgilerle devam ediyorum."
      };
      openAiTotalMs = 0;
      responseParseMs = 0;
    } else {
      const runFeelinHealthyDegradedFallback = (reason: string, rawSnippet?: string) => {
        console.error(`[matching-chat] [ALERT] ${reason}`, rawSnippet?.slice(0, 500) || "");
        const isTr = conversationLocale === "tr";
        const degradedCtx: SessionContext = {
          ...mergeFeelinHealthySession(ctx, { processingMode: "degraded" }),
          processingMode: "degraded",
        } as SessionContext;
        Object.assign(degradedCtx, ensureTreatmentFromPending(degradedCtx));
        const degradedNext = resolveNextConversationAction(degradedCtx, {
          availableClinics: fullAgencyClinics,
          locale: conversationLocale,
          isStructuredAction: structuredLocationAction,
          promptContext: degradedCtx,
        });
        if (isHardGateAction(degradedNext)) {
          const gate = buildGateResponseFromAction(degradedNext, degradedCtx);
          if (gate) {
            return {
              type: "response" as const,
              body: {
                reply: gate.reply,
                type: gate.type,
                citySelectionCard: gate.citySelectionCard,
                sideClarificationCard: gate.sideClarificationCard,
                sessionContext: gate.sessionContext,
                showClinicCards: false,
                stage: gate.stage,
              },
            };
          }
        }
        if (degradedNext.kind === "match_clinics" || degradedNext.kind === "clinic_selection") {
          Object.assign(ctx, degradedCtx);
          (ctx as any).__forceClinicMatching = true;
          return {
            type: "parsed" as const,
            parsed: {
              intent: "clinic_recommendation",
              language: conversationLocale,
              replyText: "",
              treatmentCategory: degradedCtx.lastTreatmentCategory,
              shouldCreateLead: false,
              needsFollowUp: false,
              showClinicCards: true,
              missingLeadField: null,
            },
          };
        }
        return {
          type: "response" as const,
          body: {
            reply:
              degradedNext.kind === "selected_clinic" || degradedNext.kind === "quote"
                ? (isTr
                  ? "Seçtiğiniz klinik üzerinden devam ediyoruz. Nasıl yardımcı olabilirim?"
                  : "Continuing with your selected clinic. How can I help?")
                : (isTr
                  ? "Talebinizi aldım. Bir önceki adımdan devam edelim."
                  : "I've received your request. Let's continue from the previous step."),
            type: "text",
            sessionContext: degradedCtx,
            showClinicCards: false,
            stage: degradedNext.kind,
          },
        };
      };

      try {
        // Wrap in Promise.race for 8-second hard timeout
        const timeoutPromise = new Promise<never>((_, reject) => {
          setTimeout(() => {
            const err: any = new Error("PROVIDER_TIMEOUT");
            err.code = "OPENAI_TIMEOUT";
            reject(err);
          }, 8000);
        });

        const agencyChatModel = "gpt-4o-mini";
        const temperatureResolved = resolveEffectiveAITemperature({
          rawTemperature: agencyAiConfig?.temperature,
          model: agencyChatModel,
        });
        // NOTE: This call is dual-purpose (structured JSON slots + replyText).
        // Backend hard-gates still own matching/consent/intake progression;
        // temperature only varies natural-language wording in replyText.
        const completion = await Promise.race([
          trackableAIRequest({
            clinicId: ctx.selectedClinicId || undefined,
            channel: "portal",
            requestType: "chat",
            model: agencyChatModel,
            temperature: temperatureResolved.temperature,
            omitTemperature: temperatureResolved.omitFromRequest,
            temperatureSource: temperatureResolved.source,
            maxTokens: 1200,
            responseFormat: { type: "json_object" },
            messages: [
              { role: "system", content: systemPrompt },
              ...history.slice(-6).map((h: any) => ({
                role: h.role as "user" | "assistant",
                content: typeof h.content === "string" ? h.content : JSON.stringify(h.content),
              })),
              { role: "user", content: finalMessage },
            ],
          }),
          timeoutPromise
        ]);

        openAiTotalMs = performance.now() - aiStart;
        const parseStart = performance.now();
        const raw = completion.content?.trim() ?? "{}";
        try {
          parsed = JSON.parse(raw);
          responseParseMs = performance.now() - parseStart;
        } catch (err: any) {
          if (isFeelinHealthy) {
            const fallback = runFeelinHealthyDegradedFallback("OPENAI_RESPONSE_PARSE_FAILED", raw);
            if (fallback.type === "response") {
              return jsonResponse(fallback.body, { headers: CORS });
            }
            parsed = fallback.parsed;
          } else {
            const isTr = conversationLocale === "tr";
            return jsonResponse({
              reply: isTr
                ? "Talebinizi aldım. Size uygun klinikleri hazırlayabilmem için yaklaşık bütçenizi, tercih ettiğiniz tarihi ve dil ihtiyacınızı paylaşabilir misiniz?"
                : "I've saved your request. To prepare suitable clinic options, could you share your approximate budget, preferred dates and language requirements?",
              type: "text",
              sessionContext: { ...ctx, processingMode: "degraded" },
            }, { headers: CORS });
          }
        }
      } catch (providerErr: any) {
        openAiTotalMs = performance.now() - aiStart;
        if (isFeelinHealthy) {
          const fallback = runFeelinHealthyDegradedFallback(
            providerErr?.code === "OPENAI_TIMEOUT" ? "OPENAI_TIMEOUT" : "OPENAI_PROVIDER_FAILED",
            providerErr?.message
          );
          if (fallback.type === "response") {
            return jsonResponse(fallback.body, { headers: CORS });
          }
          parsed = fallback.parsed;
        } else {
          throw providerErr;
        }
      }
    }

    // Strip markdown formatting characters from reply text
    if (parsed && typeof parsed.replyText === "string") {
      parsed.replyText = parsed.replyText.replace(/\*\*|\*|#/g, '');
    }

    // GROUNDEDNESS CHECK FOR RAG
    // Pricing questions without verified price rows must NOT be replaced with a dead-end
    // "cannot verify" message — use the approved pricing follow-up lexicon instead.
    if (relevantKbRecords && relevantKbRecords.length > 0 && 
        (parsed.intent === "clinic_question" || parsed.intent === "pricing_question" || parsed.intent === "doctor_question") &&
        parsed.replyText && !parsed.replyText.includes("doğrulamıyorum") && !parsed.replyText.includes("erişemediğim")) {
        const { validateGroundedness } = await import("@/lib/services/retrievalService");
        const contextStr = relevantKbRecords.map((k: any) => `## ${k.title}\n${k.content}`).join("\n\n");
        // Groundedness check

        const validation = await validateGroundedness(parsed.replyText, contextStr);
        if (!validation.isGrounded) {
           console.warn(`[Groundedness Failed] Reason: ${validation.reason}\nReply: ${parsed.replyText}`);
           if (parsed.intent === "pricing_question") {
             const locale =
               parsed.language !== "tr" || String(ctx.language || "").toLowerCase().startsWith("en")
                 ? "en"
                 : "tr";
             parsed.replyText = getApprovedPricingFallback(locale, {
               clinicName: parsed.clinicName || ctx.selectedClinicName || ctx.lastFocusedClinicName,
               treatmentHint: parsed.subTreatment || parsed.treatmentCategory || ctx.lastSubTreatment || ctx.lastTreatmentCategory,
             });
           } else {
             parsed.replyText = "Bu bilgiyi şu anda sistemimizdeki klinik verilerinden güvenilir şekilde doğrulayamıyorum. Yanlış yönlendirmemek için klinik ekibinden teyit edilmesi gerekir.";
           }
        }
    }

    parsed.language = conversationLocale;
    console.log(`[matching-chat] Intent: ${parsed.intent}, Treatment: ${parsed.treatmentCategory}, Sub: ${parsed.subTreatment}, Location: ${parsed.location}, ClinicName: ${parsed.clinicName}`);

    const newCtx: SessionContext = mergeFeelinHealthySession(ctx, { ...ctx }) as SessionContext;
    Object.assign(newCtx, persistAgencyConversationLanguage(newCtx, conversationLocale));
    if (parsed.treatmentCategory) newCtx.lastTreatmentCategory = parsed.treatmentCategory;
    if (!newCtx.lastTreatmentCategory) {
      Object.assign(newCtx, ensureTreatmentFromPending(newCtx, finalMessage || message));
    }
    if (parsed.subTreatment) newCtx.lastSubTreatment = parsed.subTreatment;
    if (parsed.location) newCtx.lastLocation = parsed.location;
    
    // Validate and update patient email from LLM if any.
    // Never wipe a prior valid / verified email when the model proposes an invalid string —
    // that blocked matching after completed intake during staging certification.
    if (parsed.patientEmail && parsed.patientEmail !== ctx.patientEmail) {
      const { normalizeEmail, isValidEmail } = await import("@/lib/utils/emailValidation");
      const normalized = normalizeEmail(parsed.patientEmail);
      if (isValidEmail(normalized)) {
        newCtx.patientEmail = normalized!;
        newCtx.patientEmailStatus = "verified_format";
      } else {
        const priorNormalized = normalizeEmail(ctx.patientEmail);
        const priorOk =
          ctx.patientEmailStatus === "verified_format" || isValidEmail(priorNormalized);
        if (priorOk) {
          newCtx.patientEmail = priorNormalized || ctx.patientEmail;
          newCtx.patientEmailStatus = "verified_format";
        } else {
          newCtx.patientEmail = undefined;
          newCtx.patientEmailStatus = "invalid";
          return jsonResponse({
            reply: parsed.language === "tr"
              ? "Bu e-posta adresinde küçük bir yazım hatası olabilir. Kontrol ederek yeniden paylaşabilir misiniz?"
              : "There may be a small typo in this email address. Could you check it and share it again?",
            type: "text",
            sessionContext: newCtx,
            showClinicCards: false
          }, { headers: CORS });
        }
      }
    }

    if (parsed.selectedClinicId) newCtx.selectedClinicId = parsed.selectedClinicId;
    if (parsed.selectedClinicName) newCtx.selectedClinicName = parsed.selectedClinicName;

    // Persist role transitions from structured LLM intents (backend validates exit).
    if (parsed.intent === "clinic_selected" && (parsed.selectedClinicId || newCtx.selectedClinicId)) {
      Object.assign(
        newCtx,
        enterClinicCoordinator(newCtx, {
          id: String(parsed.selectedClinicId || newCtx.selectedClinicId),
          name: String(parsed.selectedClinicName || newCtx.selectedClinicName || "Selected clinic"),
        })
      );
    }
    if (parsed.intent === "network_rediscovery") {
      if (
        resolveAssistantRole(newCtx) === "clinic_coordinator" &&
        isExplicitReturnToNetworkDiscovery(finalMessage || message)
      ) {
        Object.assign(newCtx, exitToNetworkAdvisor(newCtx));
        parsed.intent = "clinic_recommendation";
        parsed.showClinicCards = true;
      } else if (resolveAssistantRole(newCtx) === "clinic_coordinator") {
        // Reject unsolicited rediscovery while coordinator mode is active.
        parsed.intent = "clinic_question";
        parsed.showClinicCards = false;
      }
    }
    // A name proposed by the model is rejected when it reads as a treatment
    // request, so the pending request can never land in the patient record.
    if (
      parsed.patientName &&
      !isReplayedTreatmentRequest &&
      !looksLikeRequestPhrase(parsed.patientName) &&
      isPlausiblePatientFullName(parsed.patientName)
    ) {
      newCtx.patientName = parsed.patientName;
    }
    if (parsed.patientPhone) newCtx.patientPhone = parsed.patientPhone;
    if (parsed.patientCountry) newCtx.patientCountry = parsed.patientCountry;
    if (parsed.patientAge !== undefined && parsed.patientAge !== null) newCtx.patientAge = parsed.patientAge;
    if (parsed.patientGender) newCtx.patientGender = parsed.patientGender;
    if (parsed.travelDate) newCtx.travelDate = parsed.travelDate;
    // Free-text travel answers (e.g. "10-19 Eylül") must stick even if the model omits the field.
    if (!newCtx.travelDate && agencySlotsExtracted.extracted.travelDate) {
      newCtx.travelDate = agencySlotsExtracted.extracted.travelDate;
    }
    if (!newCtx.travelDate && agencySlotsExtracted.extracted.travelDateText) {
      newCtx.travelDate = agencySlotsExtracted.extracted.travelDateText;
    }
    // Consent acceptance must come from privacy_consent_response (or equivalent
    // structured action), never from free-form LLM extraction alone.
    if (parsed.quoteConsent === false) {
      newCtx.quoteConsent = false;
    }
    if (parsed.missingLeadField) newCtx.missingLeadField = parsed.missingLeadField;
    
    // Never downgrade Clinic Coordinator / completed quote stages via LLM rematch intents.
    const lockedLeadStages = new Set([
      "clinic_selected",
      "quote_request_created",
      "completed",
      "lead_capture",
      "collecting_email",
    ]);
    if (
      (parsed.intent === "clinic_recommendation" || parsed.intent === "clinic_matching") &&
      !lockedLeadStages.has(String(newCtx.leadStage || "")) &&
      resolveAssistantRole(newCtx) !== "clinic_coordinator"
    ) {
      newCtx.leadStage = "recommendation";
    }
    if (parsed.intent === "clinic_selected") newCtx.leadStage = "clinic_selected";
    if (parsed.intent === "lead_capture" && newCtx.leadStage !== "quote_request_created") {
      newCtx.leadStage = "lead_capture";
    }
    if (parsed.intent === "conversation_completed") newCtx.leadStage = "completed";
    
    // Do not manufacture acceptance from LLM shouldCreateLead + quoteConsent flags.
    if (parsed.shouldCreateLead && ctx.quoteConsent === false) {
      newCtx.quoteConsent = false;
    }

    // --- CONSENT GATING ---
    const leadAlreadyCreated = ctx.leadStage === "quote_request_created" || ctx.leadStage === "completed";
    
    const isTryingToCollectData = parsed.missingLeadField && parsed.missingLeadField !== "quoteConsent" && ["patientName", "patientPhone", "patientEmail", "patientAge"].includes(parsed.missingLeadField);
    const hasGivenHealthData = !!(
      parsed.treatmentCategory ||
      parsed.subTreatment ||
      parsed.patientAge ||
      parsed.patientGender ||
      agencySlotsExtracted.extracted.treatment ||
      (isFeelinHealthy && (parsed.intent === "clinic_recommendation" || parsed.intent === "clinic_matching" || /\b(implant|diş|zirkonyum|saç|estetik|botoks|rinoplasti|obezite|tüp bebek|tedavi|doktor|klinik|operasyon|bariatrik|veneers|crowns|dental|hair|aesthetic|rhinoplasty|surgery|treatment)\b/i.test(finalMessage || message || "")))
    );
    
    // Explicitly bypass consent gating for simple greetings when no health data is passed in current turn
    const isSimpleGreeting = (parsed.intent === "greeting" || parsed.intent === "general_info") && !hasGivenHealthData && !/\b(implant|diş|zirkonyum|saç|estetik|botoks|rinoplasti|obezite|tüp bebek|tedavi|doktor|klinik|operasyon|bariatrik|veneers|crowns|dental|hair|aesthetic|rhinoplasty|surgery|treatment)\b/i.test(finalMessage || message || "");

    const isMedicalOrTreatmentRequest = !isSimpleGreeting && (
      hasGivenHealthData ||
      parsed.shouldCreateLead ||
      parsed.requiresConsent ||
      isTryingToCollectData ||
      parsed.intent === "clinic_recommendation" ||
      parsed.intent === "clinic_matching" ||
      (isFeelinHealthy && (!!parsed.treatmentCategory || !!getAgencyTreatmentContext(newCtx).category || /\b(implant|diş|zirkonyum|saç|estetik|botoks|rinoplasti|obezite|tüp bebek|tedavi|doktor|klinik|operasyon|bariatrik|veneers|crowns|dental|hair|aesthetic|rhinoplasty|surgery|treatment)\b/i.test(finalMessage || message || "")))
    );
    
    if (isMedicalOrTreatmentRequest && privacySettings.enabled && privacySettings.requiredBeforePersonalData) {
      const sessionDeclined = ctx.quoteConsent === false || newCtx.quoteConsent === false;
      const hasConsent = await requireAcceptedAgencyConsent(
        agencyId,
        ctx.sessionId!,
        privacySettings.version
      );
      if (hasConsent) {
        ctx.quoteConsent = true;
        newCtx.quoteConsent = true;
      } else {
        if (ctx.quoteConsent === true) delete ctx.quoteConsent;
        if (newCtx.quoteConsent === true) delete newCtx.quoteConsent;
      }
      if (!hasConsent) {
        if (sessionDeclined) {
           return jsonResponse({
             reply: parsed.language === "tr" 
               ? "Daha önce onay vermediğiniz için kişiselleştirilmiş işlem yapamıyoruz. Genel konularda yardımcı olabilirim."
               : "Since you declined the privacy consent, I cannot process personal data. I can only assist with general information.",
             type: "text",
             sessionContext: ctx,
             showClinicCards: false
           }, { headers: CORS });
        }
        
        // Save the original user message so it can be re-processed after consent
        ctx.pendingUserMessage = finalMessage;
        const structuredData = getStructuredConsentData(agencyData, parsed.language || "tr");
        return jsonResponse({
           reply: structuredData.rawFallbackText || (parsed.language === "tr" ? privacySettings.consentTextTr : privacySettings.consentTextEn),
           type: "consent_request",
           privacyNoticeUrl: structuredData.privacyNoticeUrl,
           privacyNoticeLabel: structuredData.privacyNoticeLabel,
           consentStructured: {
             consentTextBeforeLink: structuredData.consentTextBeforeLink,
             privacyNoticeLabel: structuredData.privacyNoticeLabel,
             privacyNoticeUrl: structuredData.privacyNoticeUrl,
             consentTextAfterLink: structuredData.consentTextAfterLink
           },
           consentVersion: privacySettings.version,
           sessionContext: ctx,
           showClinicCards: false
        }, { headers: CORS });
      }
    }

    // ── FeelinHealthy authoritative post-LLM re-check ──
    // Same resolver as the pre-LLM gate. LLM must never invent stage order.
    if (isFeelinHealthy && newCtx.quoteConsent === true) {
      const currentLang = conversationLocale;

      // Persist / switch treatment from model + extractor (patients may change mid-flow).
      const postLlmTreatmentUpdate = applyDetectedTreatmentUpdate(newCtx, {
        message: finalMessage || message,
        extractedTreatment: agencySlotsExtracted.extracted.treatment,
        modelTreatment: parsed.treatmentCategory,
      });
      Object.assign(newCtx, postLlmTreatmentUpdate.ctx);
      if (postLlmTreatmentUpdate.changed) {
        (newCtx as any).__forceClinicMatching = true;
        parsed.intent = parsed.intent || "clinic_matching";
      }

      // Adopt a model-proposed city only when the patient's own message already
      // named that city. Never invent Istanbul from the model alone.
      if (parsed.location && !newCtx.selectedCity) {
        const parsedLoc = resolveCityAndSide(parsed.location);
        const userMentionedCity = resolveIstanbulSideFromText(finalMessage || message || "").city;
        if (parsedLoc.city && userMentionedCity === parsedLoc.city) {
          newCtx.selectedCity = parsedLoc.city;
          newCtx.lastLocation = getCityDisplayName(parsedLoc.city, currentLang);
          if (parsedLoc.side === "european" || parsedLoc.side === "anatolian") {
            newCtx.istanbul_side = parsedLoc.side;
          }
        }
      }

      // Side guidance ("Emin Değilim") — ask one travel/location follow-up; never re-show the side card.
      const sideUnresolved =
        getAgencyIstanbulSide(newCtx) === "unsure" ||
        (!newCtx.sideSelectionConfirmed &&
          getAgencyIstanbulSide(newCtx) !== "european" &&
          getAgencyIstanbulSide(newCtx) !== "anatolian");
      if (
        getAgencySelectedCity(newCtx) === "istanbul" &&
        sideUnresolved &&
        (newCtx.pendingSideGuidance ||
          /\b(fark etmez|emin degilim|emin değilim|bilmiyorum|kararsizim|kararsızım|neresi uygun|hangisi daha iyi|yardım|not sure|any|unsure|dont know|help me choose)\b/i.test(
            finalMessage || message || ""
          ))
      ) {
        newCtx.pendingSideGuidance = true;
        newCtx.istanbul_side = newCtx.istanbul_side || "unsure";
        newCtx.selectedCity = "istanbul";
        newCtx.locationSelectionConfirmed = true;
        newCtx.sideSelectionConfirmed = false;
        delete newCtx.pendingSideClarification;
        return jsonResponse(
          {
            reply: getSideGuidancePrompt(null, currentLang),
            type: "text",
            sessionContext: newCtx,
            showClinicCards: false,
            stage: "istanbul_side_selection",
          },
          { headers: CORS }
        );
      }

      const nextAction = resolveNextConversationAction(newCtx, {
        availableClinics: fullAgencyClinics,
        locale: currentLang,
        isStructuredAction: structuredLocationAction,
        promptContext: newCtx,
      });
      const fhState = deriveFeelinHealthyState(newCtx);
      newCtx.conversationStage = fhState.stage;
      newCtx.intakeStage = fhState.intake.currentGroup;

      if (isHardGateAction(nextAction) && !(ctx as any).__informationalDigression) {
        const composed = buildComposedHardGatePayload({
          nextAction,
          sessionContext: newCtx,
          locale: currentLang,
          // Slot answers must produce one deterministic reply in conversationLanguage.
          // Concatenating the LLM text caused TR+EN / TR+NL duplicate turns.
          answerText: (ctx as any).__intakeSlotTurn ? null : parsed.replyText,
          quotePreamble: (ctx as any).__quoteFlowPreamble || null,
          appointmentPreamble: (ctx as any).__appointmentFlowPreamble || null,
        });
        if (composed) {
          return jsonResponse({
            reply: composed.reply,
            type: composed.type,
            citySelectionCard: composed.citySelectionCard,
            sideClarificationCard: composed.sideClarificationCard,
            sessionContext: composed.sessionContext,
            showClinicCards: false,
            stage: composed.stage,
            stateVersion: composed.sessionContext.stateVersion,
          }, { headers: CORS });
        }
      }

      if (
        (nextAction.kind === "match_clinics" || (ctx as any).__forceClinicMatching) &&
        !(ctx as any).__informationalDigression &&
        resolveAssistantRole(newCtx) !== "clinic_coordinator" &&
        !(newCtx.lastRecommendedClinicIds && newCtx.lastRecommendedClinicIds.length > 0)
      ) {
        parsed.intent = "clinic_recommendation";
        parsed.shouldCreateLead = false;
        parsed.needsFollowUp = false;
        if (!parsed.language) parsed.language = currentLang;
      }
    }

    /* ── 5. Handle each intent type ── */

    // --- FEELINHEALTHY: Clinic Coordinator (no auto-quote) ---
    // select_clinic enters coordinator; quote is created ONLY via request_quote
    // structured action or an explicit chat shouldCreateLead later.
    if (isFeelinHealthy && resolveAssistantRole(newCtx) === "clinic_coordinator" && !leadAlreadyCreated) {
        const currentLang = conversationLocale;
      const intakeStatus = evaluateFeelinHealthyIntake(newCtx);
      const clinicFactTurn =
        Boolean((ctx as any).__informationalDigression) ||
        detectClinicFactKind(finalMessage || message) != null ||
        parsed.intent === "clinic_question" ||
        parsed.intent === "doctor_question" ||
        parsed.intent === "pricing_question";

      // Pure clinic information Q&A must not force lead qualification mid-conversation.
      if (!intakeStatus.group2Complete && !clinicFactTurn && !newCtx.intakeInformationOnly) {
        const groupPrompt = getGroupIntakePrompt(
          { ...intakeStatus, currentGroup: 2, missingFieldsInCurrentGroup: intakeStatus.missingFieldsInCurrentGroup.length
            ? intakeStatus.missingFieldsInCurrentGroup
            : ["patientName", "patientEmail"] },
          newCtx,
          currentLang
        );
        return jsonResponse({
          reply: groupPrompt,
          type: "text",
          sessionContext: newCtx,
          showClinicCards: false,
          leadStatus: newCtx.leadStage,
          shouldCreateNewLead: false,
          shouldUpdateLead: false,
        }, { headers: CORS });
      }

      // Intake complete OR informational clinic Q&A: continue to clinic handlers.
      // Do NOT auto-call persistAgencyQuoteRequest here — that was the P0 bug
      // that made every clinic-card action look like a failed quote request.
      if (!parsed.shouldCreateLead) {
        parsed.intent = parsed.intent || "clinic_question";
        parsed.showClinicCards = false;
      }
    }

    // --- CONVERSATION COMPLETED ---
    if (parsed.intent === "conversation_completed") {
      return jsonResponse({
        reply: parsed.replyText || "Rica ederim. Talebiniz ilgili kliniğe iletilmek üzere kaydedildi. Klinik ekibi sizinle en kısa sürede iletişime geçecektir. Sağlıklı günler dilerim.",
        type: "text",
        sessionContext: newCtx,
        showClinicCards: false,
        leadStatus: newCtx.leadStage,
        shouldCreateNewLead: false,
        shouldUpdateLead: false
      }, { headers: CORS });
    }

    // --- CLINIC MATCHING OR RECOMMENDATION (before lead/followup for FeelinHealthy) ---
    // Informational and post-quote turns answer the question instead of rematching;
    // the pending gate and confirmed location survive untouched.
    if (
      (parsed.intent === "clinic_matching" || parsed.intent === "clinic_recommendation" || (ctx as any).__forceClinicMatching) &&
      !(isFeelinHealthy && (ctx as any).__informationalDigression) &&
      resolveAssistantRole(newCtx) !== "clinic_coordinator"
    ) {
      let recommendations: ClinicRecommendation[] = [];
      let additionalEligibleClinicCount = 0;
      let conversionData: any = undefined;

      const feelinHealthyReady = isFeelinHealthy ? isReadyForClinicMatching(newCtx).ready : false;

      let allowFeelinHealthyMatch = !isFeelinHealthy;
      if (isFeelinHealthy) {
        const currentLang = conversationLocale;
        const matchNext = resolveNextConversationAction(newCtx, {
          availableClinics: fullAgencyClinics,
          locale: currentLang,
          promptContext: newCtx,
        });
        if (isHardGateAction(matchNext)) {
          const composed = buildComposedHardGatePayload({
            nextAction: matchNext,
            sessionContext: newCtx,
            locale: currentLang,
            answerText: (ctx as any).__intakeSlotTurn ? null : parsed.replyText,
            quotePreamble: (ctx as any).__quoteFlowPreamble || null,
            appointmentPreamble: (ctx as any).__appointmentFlowPreamble || null,
          });
          if (composed) {
            return jsonResponse({
              reply: composed.reply,
              type: composed.type,
              citySelectionCard: composed.citySelectionCard,
              sideClarificationCard: composed.sideClarificationCard,
              sessionContext: composed.sessionContext,
              showClinicCards: false,
              stage: composed.stage,
            }, { headers: CORS });
          }
        }
        allowFeelinHealthyMatch = matchNext.kind === "match_clinics" && feelinHealthyReady;
      }

      if (isFeelinHealthy && allowFeelinHealthyMatch) {
        const branchOrCat =
          parsed.treatmentCategory ||
          getAgencyTreatmentContext(newCtx).category ||
          agencySlotsExtracted.extracted.treatment;
        const locationDecision = decideFeelinHealthyLocationNextStep(newCtx, fullAgencyClinics, (parsed.language || "tr"));
        // Hard gate: never render clinics until city (and Istanbul side when needed) are known.
        if (locationDecision.step !== "ready") {
          const currentLang = conversationLocale;
          if (locationDecision.step === "ask_city") {
            const cityCard = getCitySelectionCard(locationDecision.treatmentBranch, locationDecision.availableCities, currentLang);
            newCtx.pendingCitySelection = true;
            return jsonResponse({
              reply: cityCard.message,
              type: "city_selection",
              citySelectionCard: cityCard,
              sessionContext: newCtx,
              showClinicCards: false,
            }, { headers: CORS });
          }
          if (locationDecision.step === "ask_side") {
            const cardData = getIstanbulSideClarificationCard(locationDecision.treatmentBranch, currentLang);
            newCtx.pendingSideClarification = true;
            return jsonResponse({
              reply: cardData.message,
              type: cardData.type,
              sideClarificationCard: cardData,
              sessionContext: newCtx,
              showClinicCards: false,
            }, { headers: CORS });
          }
          return jsonResponse({
            reply: getTreatmentClarificationPrompt(currentLang),
            type: "text",
            sessionContext: newCtx,
            showClinicCards: false,
          }, { headers: CORS });
        }

        const effectiveCity = locationDecision.city;
        const effectiveSide = getAgencyIstanbulSide(newCtx) || locationDecision.side;
        const curatedResult = resolveAgencyClinicRecommendations({
          category: branchOrCat,
          city: effectiveCity,
          side: effectiveSide,
          availableClinics: fullAgencyClinics,
          agencyRules: agencyMatchingRules,
          agencySlug: slug,
          agencyId,
          maxClinics,
          subTreatment: parsed.subTreatment || getAgencyTreatmentContext(newCtx).subcategory,
        });

        const linkedIds = fullAgencyClinics.map((c: any) => String(c.id));
        const activeIds = fullAgencyClinics
          .filter((c: any) => c.status === "active")
          .map((c: any) => String(c.id));
        const branchKey = String(normalizeTreatmentBranch(branchOrCat));
        const treatmentMatchedIds = fullAgencyClinics
          .filter((c: any) => {
            const cats = clinicMatchingCategories(c);
            return cats.includes(branchKey) || String(c.category || "").toLowerCase().includes(branchKey);
          })
          .map((c: any) => String(c.id));
        const cityMatchedIds = fullAgencyClinics
          .filter((c: any) => {
            const city = String(c.location?.city || "").toLowerCase();
            const want = String(effectiveCity || "").toLowerCase();
            if (!want) return false;
            if (want === "istanbul") return city.includes("istanbul") || city.includes("i̇stanbul");
            return city.includes(want);
          })
          .map((c: any) => String(c.id));
        const sideMatchedIds = curatedResult.matchingCuratedClinics.map((c: any) => String(c.id));

        const displayLimit = maxClinics;
        const displayedClinics = curatedResult.matchingCuratedClinics.slice(0, displayLimit);

        logFeelinHealthyMatchingDiagnostics(
          buildFeelinHealthyMatchingDiagnostics({
            agencyId: "feelinhealthy",
            treatmentBranch: branchKey,
            treatmentId: branchOrCat || null,
            city: effectiveCity,
            istanbulSide: effectiveSide || null,
            linkedClinicIds: linkedIds,
            activeClinicIds: activeIds,
            treatmentMatchedIds,
            cityMatchedIds,
            sideMatchedIds,
            curatedMatchedIds: curatedResult.matchingCuratedClinics.map((c: any) => String(c.id)),
            finalIds: displayedClinics.map((c: any) => String(c.id)),
          })
        );
        
        const currentLang = conversationLocale;
        const conv = calculateAdditionalCountAndConversion(curatedResult.allEligibleClinics.length, displayedClinics.length, currentLang);
        additionalEligibleClinicCount = conv.additionalCount;
        conversionData = conv;

        recommendations = displayedClinics.map((clinic: any) => {
          const { matchedPrices } = scoreClinic(clinic, allPricing, parsed);
          const cDocs = allDoctors.filter(d => d.clinicId === clinic.id);
          const trLower = (parsed.subTreatment || parsed.treatmentCategory || "").toLowerCase();
          const relevantDocs = cDocs.filter(d => {
            if (!trLower) return true;
            const dStr = [
              ...(d.treatmentCategories || []),
              ...(d.subTreatments || []),
              ...(d.highlightedTreatments || []),
              ...(d.expertiseAreas || []),
              d.specialty || ""
            ].join(" ").toLowerCase();
            return dStr.includes(trLower);
          });

          return {
            clinicId: clinic.id,
            clinicName: clinic.clinicName,
            clinicSlug: clinic.clinicSlug || clinic.clinicName?.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-+$/g, "") || clinic.id,
            clinicType: formatClinicMatchCategoryLabel(
              clinic,
              parsed.treatmentCategory || getAgencyTreatmentContext(newCtx).category,
              currentLang
            ),
            location: clinicCardLocationForPreference(
              clinic,
              currentLang,
              getAgencySelectedCity(newCtx),
              getAgencyIstanbulSide(newCtx)
            ),
            rating: clinic.rating || undefined,
            reviews: clinic.reviewCount || undefined,
            matchScore: clinicCardScore({
              clinic,
              category: parsed.treatmentCategory || getAgencyTreatmentContext(newCtx).category,
              subTreatment: parsed.subTreatment,
              city: getAgencySelectedCity(newCtx),
              side: getAgencyIstanbulSide(newCtx),
            }),
            matchedPrices: guardMatchedPrices(matchedPrices, { showPriceRange }).map((price) => ({
              ...price,
              subTreatmentName: formatSubTreatmentLabel(price.subTreatmentName, currentLang) || price.subTreatmentName,
            })),
            supportedLanguages: (clinic.supportedLanguages || []).map((l: string) => l.toUpperCase()),
            reason: clinicMatchReason(currentLang),
            profilePath: visibleClinicProfileUrl(clinic) || "",
            profileUrl: visibleClinicProfileUrl(clinic) || undefined,
            accommodation: clinic.accommodation !== false,
            transfer: clinic.transfer !== false,
            shortDescription: clinic.shortDescription || clinic.overview || "",
            doctorMatch: {
              hasRelevantDoctors: (relevantDocs.length > 0 ? relevantDocs : cDocs).length > 0,
              relevantDoctorCount: relevantDocs.length || cDocs.length,
              displayedDoctorCount: Math.min(2, relevantDocs.length || cDocs.length),
              matchBasis: relevantDocs.length > 0 ? "treatment" : "clinic_default",
              doctors: (relevantDocs.length > 0 ? relevantDocs : cDocs).map(d => ({
                id: d.id,
                fullName: resolveDoctorFullName(d),
                title: d.title || "",
                specialty: d.specialty || (d.expertiseAreas && d.expertiseAreas.length > 0 ? d.expertiseAreas[0] : ""),
                languages: d.supportedLanguages || [],
                photoUrl: d.photoUrl || null,
                experienceYears: d.experienceYears || null,
                education: d.education || null,
                shortBio: d.shortBio || null,
                treatmentCategories: d.treatmentCategories || [],
                subTreatments: d.subTreatments || []
              }))
            }
          };
        });
      } else if (!isFeelinHealthy) {
        const scored = allClinics
          .map((clinic: any) => {
            const { score, reason, matchedPrices } = scoreClinic(clinic, allPricing, parsed);
            return { clinic, score, reason, matchedPrices };
          })
          .filter(({ score }) => score > 0)
          .sort((a, b) => b.score - a.score)
          .slice(0, 3);

        recommendations = scored.map(({ clinic, score, reason, matchedPrices }: any) => ({
          clinicId: clinic.id,
          clinicName: clinic.clinicName,
          clinicSlug: clinic.clinicSlug || clinic.clinicName?.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-+$/g, "") || clinic.id,
          clinicType: clinic.category || clinic.clinicType || "",
          location: clinic.location ? `${clinic.location.city || ""}, ${clinic.location.country || ""}`.replace(/^, |, $/g, "") : "",
          rating: clinic.rating || 0,
          reviews: clinic.reviewCount || 0,
          matchScore: Math.min(99, 70 + Math.round(score / 2)),
          matchedPrices,
          supportedLanguages: (clinic.supportedLanguages || []).map((l: string) => l.toUpperCase()),
          reason,
          profilePath: `/agency-demo/medicalcenter/${clinic.clinicSlug || clinic.id}`,
          accommodation: clinic.accommodation !== false,
          transfer: clinic.transfer !== false,
          shortDescription: clinic.shortDescription || clinic.overview || "",
          doctorMatch: (() => {
            // Resolve doctors for this clinic and treatment
            const cDocs = allDoctors.filter(d => d.clinicId === clinic.id);
            const relevantDocs = cDocs.filter(d => {
              if (!parsed.subTreatment && !parsed.treatmentCategory) return true; // if no specific intent, show all
              const trLower = (parsed.subTreatment || parsed.treatmentCategory || "").toLowerCase();
              const dStr = [
                ...(d.treatmentCategories || []),
                ...(d.subTreatments || []),
                ...(d.highlightedTreatments || []),
                ...(d.expertiseAreas || []),
                d.specialty || ""
              ].join(" ").toLowerCase();
              return dStr.includes(trLower);
            });
            
            if (cDocs.length === 0) return { hasRelevantDoctors: false, relevantDoctorCount: 0, displayedDoctorCount: 0, matchBasis: "none", doctors: [] };
            
            return {
              hasRelevantDoctors: relevantDocs.length > 0,
              relevantDoctorCount: relevantDocs.length || cDocs.length,
              displayedDoctorCount: Math.min(2, relevantDocs.length || cDocs.length),
              matchBasis: relevantDocs.length > 0 ? "treatment" : "clinic_default",
              doctors: (relevantDocs.length > 0 ? relevantDocs : cDocs).map(d => ({
                id: d.id,
                fullName: resolveDoctorFullName(d),
                title: d.title || "",
                specialty: d.specialty || (d.expertiseAreas && d.expertiseAreas.length > 0 ? d.expertiseAreas[0] : ""),
                languages: d.supportedLanguages || [],
                photoUrl: d.photoUrl || null,
                experienceYears: d.experienceYears || null,
                education: d.education || null,
                shortBio: d.shortBio || null,
                treatmentCategories: d.treatmentCategories || [],
                subTreatments: d.subTreatments || []
              }))
            };
          })()
        }));
      }

      // FeelinHealthy must only report a matching outcome when matching actually ran.
      // Otherwise (post-quote, clinic already selected) an untouched empty array
      // would surface as "no partner clinic found".
      const shouldEmitRecommendations =
        !isFeelinHealthy || (feelinHealthyReady && allowFeelinHealthyMatch);

      if (shouldEmitRecommendations) {
        if (isFeelinHealthy) {
          recommendations = recommendations.slice(0, maxClinics);
        }

        if (recommendations.length > 0) {
          newCtx.lastRecommendedClinicIds = recommendations.map((r) => r.clinicId);
          newCtx.lastFocusedClinicId = recommendations[0].clinicId;
          newCtx.lastFocusedClinicName = recommendations[0].clinicName;
          newCtx.leadStage = "recommendation";
        }

        const replyLang = conversationLocale;
        let readyReply = isFeelinHealthy
          ? getClinicMatchingReadyReply(replyLang, recommendations.length)
          : (parsed.replyText || (replyLang === "tr"
            ? `${parsed.subTreatment || "Tedaviniz"} için ${recommendations.length} uygun klinik buldum.`
            : `I found ${recommendations.length} suitable clinic(s) for ${parsed.subTreatment || "your treatment"}.`));

        if ((newCtx as any).__sideGuidanceReply) {
          readyReply = `${(newCtx as any).__sideGuidanceReply}\n\n${readyReply}`;
          delete (newCtx as any).__sideGuidanceReply;
        }

        // Empty match: always escalate to clickable city options (never text-only loop).
        if (isFeelinHealthy && recommendations.length === 0) {
          const emptyBranchRaw =
            parsed.treatmentCategory ||
            getAgencyTreatmentContext(newCtx).category ||
            agencySlotsExtracted.extracted.treatment;
          const emptyBranchKey = String(normalizeTreatmentBranch(emptyBranchRaw));
          const emptyLocation = decideFeelinHealthyLocationNextStep(
            newCtx,
            fullAgencyClinics,
            replyLang
          );
          const emptyCity = emptyLocation.city;
          const emptySide = getAgencyIstanbulSide(newCtx) || emptyLocation.side;
          const emptyCurated = getCuratedClinicsForFeelinHealthy(
            emptyBranchRaw || emptyBranchKey,
            emptyCity,
            emptySide,
            fullAgencyClinics
          );
          const supportLabels = (emptyCurated.supportedLocationsForBranch || []).map((l: any) =>
            replyLang === "en" ? l.displayNameEn : l.displayNameTr
          );

          // Istanbul without a side is an unfinished location step, not a dead end:
          // keep the city and finish side selection instead of re-asking the city.
          if (emptyLocation.step === "ask_side") {
            const sideCard = getIstanbulSideClarificationCard(
              emptyLocation.treatmentBranch,
              replyLang
            );
            newCtx.pendingSideClarification = true;
            return jsonResponse({
              reply: sideCard.message,
              type: sideCard.type,
              sideClarificationCard: sideCard,
              sessionContext: newCtx,
              showClinicCards: false,
              shouldCreateNewLead: false,
              shouldUpdateLead: false,
            }, { headers: CORS });
          }

          const escalation = buildEmptyMatchCityEscalation({
            locale: replyLang,
            branchKey: emptyBranchKey,
            availableClinics: fullAgencyClinics,
            sessionContext: newCtx,
            supportedLocationLabels: supportLabels,
          });
          if (escalation) {
            Object.assign(newCtx, escalation.sessionContext);
            return jsonResponse(
              {
                reply: escalation.reply,
                type: escalation.type,
                citySelectionCard: escalation.citySelectionCard,
                sessionContext: newCtx,
                showClinicCards: false,
                shouldCreateNewLead: false,
                shouldUpdateLead: false,
              },
              { headers: CORS }
            );
          }

          // No curated cities — text fallback only (rare).
          readyReply = getEmptyMatchProcessReply({
            locale: replyLang,
            branchKey: emptyBranchKey,
            city: emptyCity,
            side: emptySide,
            supportedLocationLabels: supportLabels,
          });
          newCtx.lastEmptyMatchKey = `${emptyBranchKey}|${emptyCity || ""}|${String(emptySide || "")}`;
          return jsonResponse({
            reply: readyReply,
            type: "location_negotiation",
            sessionContext: newCtx,
            showClinicCards: false,
            shouldCreateNewLead: false,
            shouldUpdateLead: false,
          }, { headers: CORS });
        }

        return jsonResponse({
          reply: readyReply,
          type: "clinic_recommendations",
          clinics: recommendations,
          additionalEligibleClinicCount,
          conversionData,
          sessionContext: newCtx,
          showClinicCards: true,
          shouldCreateNewLead: false,
          shouldUpdateLead: false,
        }, { headers: CORS });
      }
    }

    // Coordinator: treat rematch intents as clinic Q&A instead.
    if (
      resolveAssistantRole(newCtx) === "clinic_coordinator" &&
      (parsed.intent === "clinic_matching" || parsed.intent === "clinic_recommendation")
    ) {
      parsed.intent = "clinic_question";
      parsed.showClinicCards = false;
      if (!parsed.selectedClinicName) parsed.selectedClinicName = newCtx.selectedClinicName;
      if (!parsed.clinicName) parsed.clinicName = newCtx.selectedClinicName;
    }

    // --- SHOULD CREATE LEAD (only after clinic matching had its chance) ---
    if (parsed.shouldCreateLead && !leadAlreadyCreated) {
      if (isFeelinHealthy && !isQuoteContactComplete(newCtx)) {
        const quoteIntake = evaluateFeelinHealthyIntake(newCtx);
        return jsonResponse({
          reply: getGroupIntakePrompt(
            { ...quoteIntake, currentGroup: 2 },
            newCtx,
            conversationLocale
          ),
          type: "text",
          sessionContext: newCtx,
          showClinicCards: true,
          shouldCreateNewLead: false,
        }, { headers: CORS });
      }
      if (
        isFeelinHealthy &&
        isReadyForClinicMatching(newCtx).ready &&
        !newCtx.lastRecommendedClinicIds?.length &&
        resolveAssistantRole(newCtx) !== "clinic_coordinator"
      ) {
        // Safety net: never create a lead before the first clinic recommendation.
        parsed.intent = "clinic_recommendation";
      } else {
        if (newCtx.patientEmailStatus !== "verified_format" && !newCtx.patientEmail?.includes("@")) {
           newCtx.leadStage = "collecting_email";
           return jsonResponse({
             reply: parsed.language === "tr" 
               ? "Talebinizi tamamlayabilmemiz ve süreçle ilgili sizi bilgilendirebilmemiz için geçerli bir e-posta adresine ihtiyacımız bulunuyor."
               : "To complete your request and keep you informed about the process, we need a valid email address.",
             type: "email_request",
             sessionContext: newCtx,
             showClinicCards: false,
             leadStatus: newCtx.leadStage,
             shouldCreateNewLead: false,
             shouldUpdateLead: false
           }, { headers: CORS });
        }

        if (isFeelinHealthy) {
          const guestLimit = FEELINHEALTHY_CONFIG.guestQuoteClinicSelectionLimit;
          // Canonical selected list is authoritative; do not expand via selectedClinicId.
          const selectedClinicIdsCanonical = getAgencySelectedClinicIds(newCtx);
          const clinicIdsForQuote = selectedClinicIdsCanonical.slice(0, guestLimit);
          if (selectedClinicIdsCanonical.length > guestLimit) {
            return jsonResponse({
              reply:
                parsed.language !== "tr"
                  ? `You can select up to ${guestLimit} clinics for quote comparison.`
                  : `Teklif karşılaştırması için en fazla ${guestLimit} klinik seçebilirsiniz.`,
              type: "text",
              sessionContext: {
                ...newCtx,
                selectedClinicIds: clinicIdsForQuote,
              },
              showClinicCards: true,
              shouldCreateNewLead: false,
            }, { status: 400, headers: CORS });
          }
          const { persistAgencyQuoteRequest } = await import("@/lib/services/agencyQuoteRequestService");
          const persistResult = await persistAgencyQuoteRequest({
            agencyId,
            // Correlation id only — persistAgencyQuoteRequest still verifies DB consent.
            conversationId: String(getAgencySessionId(newCtx) || getAgencySessionId(ctx) || ""),
            clinicIds: clinicIdsForQuote,
            patientEmail: String(newCtx.patientEmail),
            patientName: getAgencyPatientName(newCtx),
            patientPhone: newCtx.patientPhone,
            patientAge: typeof newCtx.patientAge === "number" ? newCtx.patientAge : undefined,
            patientGender: newCtx.patientGender,
            country: newCtx.patientCountry,
            language: parsed.language || "tr",
            treatmentCategory:
              getAgencyTreatmentContext(newCtx).category || parsed.treatmentCategory,
            treatmentSubcategory:
              getAgencyTreatmentContext(newCtx).subcategory || parsed.subTreatment,
            treatmentName: getAgencyTreatmentContext(newCtx).category || "",
            selectedCity: getAgencySelectedCity(newCtx),
            istanbulSide: getAgencyIstanbulSide(newCtx) || undefined,
            travelDate: getAgencyTravelDate(newCtx),
            source: "ai_widget",
            partnerRef: (newCtx as any).partnerRef || (sessionContext as any).partnerRef || null,
            aiAssisted: true,
          });
          if (!persistResult.ok) {
            const consentBlocked =
              typeof persistResult.errorCode === "string" &&
              persistResult.errorCode.startsWith("CONSENT_");
            if (consentBlocked) {
              const locale = conversationLocale;
              const structuredData = getStructuredConsentData(agencyData, locale);
              const noticeUrl =
                slug === "feelinhealthy"
                  ? "https://www.feelinhealthy.com/kvkk"
                  : structuredData.privacyNoticeUrl || "https://www.feelinhealthy.com/kvkk";
              return jsonResponse({
                reply:
                  locale === "en"
                    ? agencyData.privacySettings?.consentTextEn ||
                      "We need your consent to list clinics that match your criteria and evaluate your request."
                    : agencyData.privacySettings?.consentTextTr ||
                      "Kriterlerinize uyan klinikleri listeleyebilmemiz ve talebinizi değerlendirebilmemiz için onayınıza ihtiyaç duyuyoruz.",
                type: "consent_request",
                privacyNoticeUrl: noticeUrl,
                privacyNoticeLabel: structuredData.privacyNoticeLabel || "Aydınlatma metnini",
                consentStructured: {
                  consentTextBeforeLink:
                    structuredData.consentTextBeforeLink ||
                    "Kriterlerinize uyan klinikleri listeleyebilmemiz ve talebinizi değerlendirebilmemiz için paylaşacağınız kişisel ve sağlıkla ilgili verileri işlememize yönelik onayınıza ihtiyaç duyuyoruz. ",
                  privacyNoticeLabel: structuredData.privacyNoticeLabel || "Aydınlatma metnini",
                  privacyNoticeUrl: noticeUrl,
                  consentTextAfterLink:
                    structuredData.consentTextAfterLink || " inceleyerek devam edebilirsiniz.",
                },
                consentVersion: agencyData.privacySettings?.version || "v1.0",
                sessionContext: newCtx,
                showClinicCards: false,
                shouldCreateNewLead: false,
                quotePersistError: persistResult.errorCode,
              }, { headers: CORS });
            }
            return jsonResponse({
              reply:
                parsed.language !== "tr"
                  ? "We could not save your quote request right now. Please try again shortly."
                  : "Teklif talebinizi şu anda kaydedemedik. Lütfen kısa süre sonra yeniden deneyin.",
              type: "text",
              sessionContext: newCtx,
              showClinicCards: false,
              shouldCreateNewLead: false,
              quotePersistError: persistResult.errorCode,
            }, { headers: CORS });
          }
          newCtx.leadStage = "quote_request_created";
          newCtx.leadId = persistResult.leadId;
          newCtx.quoteId = persistResult.quoteId;
          return jsonResponse({
            reply:
              parsed.replyText ||
              (parsed.language !== "tr"
                ? "Your quote request has been created successfully. The FeelinHealthy team will review it and contact you shortly."
                : "Teklif talebiniz başarıyla oluşturuldu. FeelinHealthy ekibi talebinizi inceleyerek sizinle iletişime geçecektir."),
            type: "text",
            sessionContext: newCtx,
            showClinicCards: false,
            leadStatus: newCtx.leadStage,
            shouldCreateNewLead: false,
            shouldUpdateLead: false,
            leadId: persistResult.leadId,
            quoteId: persistResult.quoteId,
          }, { headers: CORS });
        }

        // Non-FH (product-global): hard consent gate + server-side lead persist.
        // Never return success / shouldCreateNewLead based on session quoteConsent alone.
        {
          const locale = conversationLocale;
          // Correlation id for consent lookup — not itself proof of consent.
          const conversationId = String(
            getAgencySessionId(newCtx) || getAgencySessionId(ctx) || ""
          );
          const {
            resolveAgencyConsentVersion,
            verifyAcceptedAgencyConsent,
            consentVerificationErrorCode,
          } = await import("@/lib/services/agencyConsentService");
          const privacyVersion = resolveAgencyConsentVersion(agencyData.privacySettings);
          const consentCheck = await verifyAcceptedAgencyConsent(
            agencyId,
            conversationId,
            privacyVersion
          );
          if (!consentCheck.ok) {
            const structuredData = getStructuredConsentData(agencyData, locale);
            const noticeUrl = structuredData.privacyNoticeUrl || "https://www.feelinhealthy.com/kvkk";
            return jsonResponse({
              reply:
                locale === "en"
                  ? agencyData.privacySettings?.consentTextEn ||
                    "We need your consent before we can create your treatment request."
                  : agencyData.privacySettings?.consentTextTr ||
                    "Tedavi talebinizi oluşturmadan önce onayınıza ihtiyaç duyuyoruz.",
              type: "consent_request",
              privacyNoticeUrl: noticeUrl,
              privacyNoticeLabel: structuredData.privacyNoticeLabel || "Aydınlatma metnini",
              consentStructured: {
                consentTextBeforeLink: structuredData.consentTextBeforeLink,
                privacyNoticeLabel: structuredData.privacyNoticeLabel,
                privacyNoticeUrl: noticeUrl,
                consentTextAfterLink: structuredData.consentTextAfterLink,
              },
              consentVersion: privacyVersion,
              sessionContext: newCtx,
              showClinicCards: false,
              shouldCreateNewLead: false,
              quotePersistError: consentVerificationErrorCode(consentCheck) || "CONSENT_REQUIRED",
            }, { headers: CORS });
          }

          const clinicIdsForLead = getAgencySelectedClinicIds(newCtx);
          if (clinicIdsForLead.length === 0) {
            return jsonResponse({
              reply:
                locale === "en"
                  ? "Please select at least one clinic before we create your request."
                  : "Talebinizi oluşturmadan önce lütfen en az bir klinik seçin.",
              type: "text",
              sessionContext: newCtx,
              showClinicCards: true,
              shouldCreateNewLead: false,
            }, { headers: CORS });
          }

          try {
            const { submitAgencyLead } = await import("@/lib/services/leadSubmissionService");
            const leadResult = await submitAgencyLead({
              agencyId,
              conversationId,
              clinicIds: clinicIdsForLead,
              patientEmail: String(newCtx.patientEmail || ""),
              patientName: getAgencyPatientName(newCtx) || undefined,
              patientPhone: newCtx.patientPhone || undefined,
              patientAge: typeof newCtx.patientAge === "number" ? newCtx.patientAge : undefined,
              patientGender: newCtx.patientGender || undefined,
              country: newCtx.patientCountry || undefined,
              language: parsed.language || "tr",
              treatmentCategory:
                getAgencyTreatmentContext(newCtx).category ||
                parsed.treatmentCategory ||
                undefined,
              treatmentSubcategory:
                getAgencyTreatmentContext(newCtx).subcategory ||
                parsed.subTreatment ||
                undefined,
              selectedCity: getAgencySelectedCity(newCtx) || undefined,
              istanbulSide: getAgencyIstanbulSide(newCtx) || undefined,
              travelDate: getAgencyTravelDate(newCtx) || undefined,
              source: "ai_widget",
            partnerRef: (newCtx as any).partnerRef || (sessionContext as any).partnerRef || null,
            aiAssisted: true,
            });
            newCtx.leadStage = "quote_request_created";
            newCtx.leadId = leadResult.leadId;
            return jsonResponse({
              reply: parsed.replyText || (locale === "en"
                ? "Your request has been created successfully."
                : "Harika, talebinizi başarıyla oluşturdum."),
              type: "text",
              sessionContext: newCtx,
              showClinicCards: false,
              leadStatus: newCtx.leadStage,
              shouldCreateNewLead: false,
              shouldUpdateLead: false,
              leadId: leadResult.leadId,
            }, { headers: CORS });
          } catch (leadErr: any) {
            const errorCode = String(leadErr?.message || "LEAD_PERSIST_FAILED");
            if (errorCode.startsWith("CONSENT_")) {
              const structuredData = getStructuredConsentData(agencyData, locale);
              return jsonResponse({
                reply:
                  locale === "en"
                    ? "We need your consent before we can create your treatment request."
                    : "Tedavi talebinizi oluşturmadan önce onayınıza ihtiyaç duyuyoruz.",
                type: "consent_request",
                consentVersion: privacyVersion,
                sessionContext: newCtx,
                showClinicCards: false,
                shouldCreateNewLead: false,
                quotePersistError: errorCode,
                privacyNoticeUrl: structuredData.privacyNoticeUrl,
              }, { headers: CORS });
            }
            return jsonResponse({
              reply:
                locale === "en"
                  ? "We could not save your request right now. Please try again shortly."
                  : "Talebinizi şu anda kaydedemedik. Lütfen kısa süre sonra yeniden deneyin.",
              type: "text",
              sessionContext: newCtx,
              showClinicCards: false,
              shouldCreateNewLead: false,
              quotePersistError: errorCode,
            }, { headers: CORS });
          }
        }
      }
    }

    // --- FOLLOW-UP OR LEAD CAPTURE ---
    // Clinic Coordinator: never rematch from followup; fall through to clinic Q&A handlers.
    if (
      resolveAssistantRole(newCtx) !== "clinic_coordinator" &&
      (parsed.intent === "followup" || parsed.needsFollowUp || parsed.intent === "lead_capture")
    ) {
      if (isFeelinHealthy && isReadyForClinicMatching(newCtx).ready) {
        // Fall through is not possible after return paths above; re-enter matching.
        parsed.intent = "clinic_recommendation";
      } else {
        return jsonResponse({
          reply: parsed.replyText || "Lütfen gerekli bilgileri paylaşır mısınız?",
          type: "text",
          sessionContext: newCtx,
          showClinicCards: parsed.showClinicCards === true,
        }, { headers: CORS });
      }
    } else if (
      resolveAssistantRole(newCtx) === "clinic_coordinator" &&
      (parsed.intent === "followup" || parsed.needsFollowUp)
    ) {
      parsed.intent = "clinic_question";
      parsed.showClinicCards = false;
    } else if (
      resolveAssistantRole(newCtx) === "clinic_coordinator" &&
      parsed.intent === "lead_capture"
    ) {
      return jsonResponse({
        reply:
          parsed.replyText ||
          (parsed.language !== "tr"
            ? "Your request is noted for this clinic. How else can I help with your visit?"
            : "Talebiniz bu klinik için not edildi. Ziyaretinizle ilgili başka nasıl yardımcı olabilirim?"),
        type: "text",
        sessionContext: newCtx,
        showClinicCards: false,
        leadStatus: newCtx.leadStage,
      }, { headers: CORS });
    }

    // If followup/lead path redirected into matching, run it once more here.
    // Never rematch while Clinic Patient Coordinator mode is active.
    if (
      isFeelinHealthy &&
      resolveAssistantRole(newCtx) !== "clinic_coordinator" &&
      (parsed.intent === "clinic_matching" || parsed.intent === "clinic_recommendation")
    ) {
      const branchOrCat =
        parsed.treatmentCategory ||
        getAgencyTreatmentContext(newCtx).category ||
        agencySlotsExtracted.extracted.treatment;
      const locationDecision = decideFeelinHealthyLocationNextStep(newCtx, fullAgencyClinics, (parsed.language || "tr"));
      if (locationDecision.step === "ready") {
        const effectiveCity = locationDecision.city;
        const effectiveSide = getAgencyIstanbulSide(newCtx) || locationDecision.side;
        const curatedResult = resolveAgencyClinicRecommendations({
          category: branchOrCat,
          city: effectiveCity,
          side: effectiveSide,
          availableClinics: fullAgencyClinics,
          agencyRules: agencyMatchingRules,
          agencySlug: slug,
          agencyId,
          maxClinics,
          subTreatment: parsed.subTreatment || getAgencyTreatmentContext(newCtx).subcategory,
        });
        const displayedClinics = curatedResult.matchingCuratedClinics.slice(0, maxClinics);
        const currentLang = conversationLocale;
        const conv = calculateAdditionalCountAndConversion(curatedResult.allEligibleClinics.length, displayedClinics.length, currentLang);
        const recommendations = displayedClinics.map((clinic: any) => {
          const { matchedPrices } = scoreClinic(clinic, allPricing, parsed);
          return {
            clinicId: clinic.id,
            clinicName: clinic.clinicName,
            clinicSlug: clinic.clinicSlug || clinic.id,
            clinicType: formatClinicMatchCategoryLabel(
              clinic,
              parsed.treatmentCategory || getAgencyTreatmentContext(newCtx).category,
              currentLang
            ),
            location: clinicCardLocationForPreference(
              clinic,
              currentLang,
              getAgencySelectedCity(newCtx),
              getAgencyIstanbulSide(newCtx)
            ),
            rating: clinic.rating || undefined,
            reviews: clinic.reviewCount || undefined,
            matchScore: clinicCardScore({
              clinic,
              category: parsed.treatmentCategory || getAgencyTreatmentContext(newCtx).category,
              subTreatment: parsed.subTreatment,
              city: getAgencySelectedCity(newCtx),
              side: getAgencyIstanbulSide(newCtx),
            }),
            matchedPrices: guardMatchedPrices(matchedPrices, { showPriceRange }).map((price) => ({
              ...price,
              subTreatmentName: formatSubTreatmentLabel(price.subTreatmentName, currentLang) || price.subTreatmentName,
            })),
            supportedLanguages: (clinic.supportedLanguages || []).map((l: string) => l.toUpperCase()),
            reason: clinicMatchReason(currentLang),
            profilePath: visibleClinicProfileUrl(clinic) || "",
            profileUrl: visibleClinicProfileUrl(clinic) || undefined,
            accommodation: clinic.accommodation !== false,
            transfer: clinic.transfer !== false,
            shortDescription: clinic.shortDescription || clinic.overview || "",
          } as ClinicRecommendation;
        });
        if (recommendations.length > 0) {
          newCtx.lastRecommendedClinicIds = recommendations.map((r) => r.clinicId);
          newCtx.lastFocusedClinicId = recommendations[0].clinicId;
          newCtx.lastFocusedClinicName = recommendations[0].clinicName;
          newCtx.leadStage = "recommendation";
        }
        return jsonResponse({
          reply: getClinicMatchingReadyReply(currentLang, recommendations.length),
          type: "clinic_recommendations",
          clinics: recommendations,
          additionalEligibleClinicCount: conv.additionalCount,
          conversionData: conv,
          sessionContext: newCtx,
          showClinicCards: true,
          shouldCreateNewLead: false,
          shouldUpdateLead: false,
        }, { headers: CORS });
      }
    }

    // --- CLINIC SELECTED OR CLINIC QUESTION ---
    if (parsed.intent === "clinic_question" || parsed.intent === "clinic_selected") {
      const clinicName =
        parsed.selectedClinicName ||
        parsed.clinicName ||
        newCtx.selectedClinicName ||
        ctx.lastFocusedClinicName;
      // IMPORTANT: use fullAgencyClinics — `allClinics` may be truncated to 10 for the LLM
      // prompt and exclude the recommended clinic (e.g. BHT), causing false "not found".
      const clinicPool =
        Array.isArray(fullAgencyClinics) && fullAgencyClinics.length > 0
          ? fullAgencyClinics
          : allClinics;
      const coordinatorId = getCoordinatorClinicId(newCtx);
      const clinic = resolveClinicFromPool(clinicPool, {
        clinicId:
          parsed.selectedClinicId ||
          coordinatorId ||
          newCtx.selectedClinicId ||
          newCtx.lastFocusedClinicId ||
          null,
        clinicName: clinicName || null,
      });

      if (clinic) {
        const cPricing = allPricing.filter((p: any) => p.clinicId === clinic.id || (p.clinicName && clinic.clinicName && p.clinicName.toLowerCase() === clinic.clinicName.toLowerCase()));
        newCtx.lastFocusedClinicId = clinic.id;
        newCtx.lastFocusedClinicName = clinic.clinicName;

        const miniCard: ClinicRecommendation = {
          clinicId: clinic.id,
          clinicName: clinic.clinicName,
          clinicSlug: clinic.clinicSlug || clinic.id,
          clinicType: clinic.category || clinic.clinicType || "",
          location: clinic.location ? `${clinic.location.city || ""}, ${clinic.location.country || ""}`.replace(/^, |, $/g, "") : "",
          rating: clinic.rating || 0,
          reviews: clinic.reviewCount || 0,
          matchScore: 0,
          matchedPrices: cPricing.slice(0, 6).map(toMatchedPrice),
          supportedLanguages: (clinic.supportedLanguages || []).map((l: string) => l.toUpperCase()),
          reason: "",
          profilePath: `/agency-demo/medicalcenter/${clinic.clinicSlug || clinic.id}`,
          accommodation: clinic.accommodation !== false,
          transfer: clinic.transfer !== false,
          shortDescription: clinic.shortDescription || "",
          doctorMatch: (() => {
            const cDocs = allDoctors.filter(d => d.clinicId === clinic.id);
            if (cDocs.length === 0) return { hasRelevantDoctors: false, relevantDoctorCount: 0, displayedDoctorCount: 0, matchBasis: "none", doctors: [] };
            return {
              hasRelevantDoctors: true,
              relevantDoctorCount: cDocs.length,
              displayedDoctorCount: Math.min(2, cDocs.length),
              matchBasis: "clinic_default",
              doctors: cDocs.map(d => ({
                id: d.id,
                fullName: resolveDoctorFullName(d),
                title: d.title || "",
                specialty: d.specialty || (d.expertiseAreas && d.expertiseAreas.length > 0 ? d.expertiseAreas[0] : ""),
                languages: d.supportedLanguages || [],
                photoUrl: d.photoUrl || null,
                experienceYears: d.experienceYears || null,
                education: d.education || null,
                shortBio: d.shortBio || null,
                treatmentCategories: d.treatmentCategories || [],
                subTreatments: d.subTreatments || []
              }))
            };
          })()
        };

        let clinicReply =
          parsed.replyText || `${clinic.clinicName} hakkında bilgi.`;
        if (containsUnsupportedClinicMarketingClaim(clinicReply)) {
          const treatmentHint =
            getAgencyTreatmentContext(newCtx).category ||
            parsed.treatmentCategory ||
            null;
          const expertiseFact = buildVerifiedClinicFactReply({
            kind: "expertise",
            locale: parsed.language || "tr",
            clinicName: clinic.clinicName || "Clinic",
            doctorCount: null,
            offersTreatment: clinicOffersTreatmentCategory(clinic, treatmentHint),
            explicitSpecialization: clinicHasExplicitSpecialization(
              clinic,
              treatmentHint
            ),
            treatmentLabel: treatmentHint,
          });
          clinicReply = expertiseFact.reply;
        }

        return jsonResponse({
          reply: clinicReply,
          type: "clinic_answer",
          clinics: [miniCard],
          sessionContext: newCtx,
          showClinicCards: false, // DO NOT REPEAT CLINIC CARD ON CLINIC QUESTIONS
        }, { headers: CORS });
      }

      // Coordinator / selected clinic already known in session — never claim "not found".
      if (
        resolveAssistantRole(newCtx) === "clinic_coordinator" ||
        newCtx.selectedClinicId ||
        newCtx.selectedClinicName
      ) {
        const knownName =
          newCtx.selectedClinicName ||
          clinicName ||
          (parsed.language !== "tr" ? "this clinic" : "bu klinik");
        return jsonResponse({
          reply:
            parsed.replyText ||
            (parsed.language !== "tr"
              ? `We're continuing with ${knownName}. What would you like to know about the clinic, doctors, treatment process, or pricing?`
              : `${knownName} ile devam ediyoruz. Klinik, doktorlar, tedavi süreci veya fiyatlandırma hakkında ne öğrenmek istersiniz?`),
          type: "clinic_answer",
          sessionContext: newCtx,
          showClinicCards: false,
        }, { headers: CORS });
      }

      return jsonResponse({
        reply: parsed.replyText || (parsed.language === "tr"
          ? "Belirttiğiniz klinik sistemde bulunamadı."
          : "The specified clinic was not found."),
        type: "text",
        sessionContext: newCtx,
        showClinicCards: parsed.showClinicCards === true,
      }, { headers: CORS });
    }

    // --- PRICING QUESTION ---
    if (parsed.intent === "pricing_question") {
      const clinicName = parsed.clinicName || ctx.lastFocusedClinicName;
      let clinic: any = null;
      if (clinicName) {
        const nameLower = clinicName.toLowerCase();
        clinic = allClinics.find((c: any) => c.clinicName?.toLowerCase().includes(nameLower));
      }

      let relevantPricing = clinic
        ? allPricing.filter((p: any) => p.clinicId === clinic.id || (p.clinicName && clinic.clinicName && p.clinicName.toLowerCase() === clinic.clinicName.toLowerCase()))
        : allPricing;

      if (parsed.subTreatment) {
        const subLower = parsed.subTreatment.toLowerCase();
        const filtered = relevantPricing.filter((p: any) =>
          (p.subTreatmentName || p.treatmentName || "").toLowerCase().includes(subLower)
        );
        if (filtered.length > 0) relevantPricing = filtered;
      }

      const miniCard = clinic ? [{
        clinicId: clinic.id,
        clinicName: clinic.clinicName,
        clinicSlug: clinic.clinicSlug || clinic.id,
        clinicType: clinic.category || "",
        location: clinic.location ? `${clinic.location.city || ""}, ${clinic.location.country || ""}`.replace(/^, |, $/g, "") : "",
        rating: clinic.rating || 0,
        reviews: clinic.reviewCount || 0,
        matchScore: 0,
        matchedPrices: relevantPricing.slice(0, 8).map(toMatchedPrice),
        supportedLanguages: (clinic.supportedLanguages || []).map((l: string) => l.toUpperCase()),
        reason: "",
        profilePath: `/agency-demo/medicalcenter/${clinic.clinicSlug || clinic.id}`,
        accommodation: clinic.accommodation !== false,
        transfer: clinic.transfer !== false,
        shortDescription: "",
      } as ClinicRecommendation] : undefined;

      if (clinic) {
        newCtx.lastFocusedClinicId = clinic.id;
        newCtx.lastFocusedClinicName = clinic.clinicName;
      }

      const locale =
        parsed.language !== "tr" || String(newCtx.language || "").toLowerCase().startsWith("en")
          ? "en"
          : "tr";
      const hasVerifiedPrices = Array.isArray(relevantPricing) && relevantPricing.length > 0;
      const replyWhenNoPrice = getApprovedPricingFallback(locale, {
        clinicName: clinic?.clinicName || parsed.clinicName || newCtx.selectedClinicName || newCtx.lastFocusedClinicName,
        treatmentHint:
          parsed.subTreatment ||
          parsed.treatmentCategory ||
          newCtx.lastSubTreatment ||
          newCtx.lastTreatmentCategory,
      });
      // Prefer LLM wording when prices exist; when missing, never leave a dead-end stub.
      const reply =
        hasVerifiedPrices
          ? parsed.replyText || replyWhenNoPrice
          : (parsed.replyText &&
              !/bilgim yok|doğrulayamıyorum|no information|don't have (any )?information|cannot verify/i.test(
                parsed.replyText
              )
              ? parsed.replyText
              : replyWhenNoPrice);

      return jsonResponse({
        reply,
        type: "pricing_answer",
        clinics: miniCard,
        sessionContext: newCtx,
      }, { headers: CORS });
    }

    // --- DOCTOR QUESTION ---
    if (parsed.intent === "doctor_question") {
      const clinicName = parsed.clinicName || ctx.lastFocusedClinicName;
      let clinic: any = null;
      if (clinicName) {
        clinic =
          resolveNamedConnectedClinic(String(clinicName), fullAgencyClinics) ||
          fullAgencyClinics.find((c: any) =>
            String(c.clinicName || "")
              .toLowerCase()
              .includes(String(clinicName).toLowerCase())
          );
      }
      if (!clinic && ctx.lastFocusedClinicId) {
        clinic = fullAgencyClinics.find(
          (c: any) => String(c.id) === String(ctx.lastFocusedClinicId)
        );
      }

      if (clinic) {
        newCtx.lastFocusedClinicId = clinic.id;
        newCtx.lastFocusedClinicName = clinic.clinicName;

        const doctors = (allDoctors || []).filter(
          (d: any) =>
            String(d.clinicId) === String(clinic.id) && isDoctorActivelyListed(d)
        );
        const lang = parsed.language || "tr";
        const countInfo = resolveVerifiedDoctorCount(clinic, doctors);
        const factKind = detectClinicFactKind(finalMessage || message) || "doctor_list";

        if (factKind === "doctor_count" || doctors.length === 0) {
          const fact = buildVerifiedClinicFactReply({
            kind: factKind === "doctor_count" ? "doctor_count" : "doctor_list",
            locale: lang,
            clinicName: clinic.clinicName || "Clinic",
            doctorCount: countInfo,
            doctors: doctors.map((d: any) => ({
              name: resolveDoctorFullName(d),
              specialties: resolveDoctorSpecialtyList(d),
            })),
          });
          let reply = fact.reply;
          if (
            !fact.verified &&
            containsUnsupportedClinicMarketingClaim(parsed.replyText)
          ) {
            reply = fact.reply;
          }
          return jsonResponse({
            reply,
            type: "doctor_answer",
            sessionContext: newCtx,
          }, { headers: CORS });
        }

        if (doctors.length > 0) {
          const fact = buildVerifiedClinicFactReply({
            kind: "doctor_list",
            locale: lang,
            clinicName: clinic.clinicName || "Clinic",
            doctorCount: countInfo,
            doctors: doctors.map((d: any) => ({
              name: resolveDoctorFullName(d),
              specialties: resolveDoctorSpecialtyList(d),
            })),
          });
          return jsonResponse({
            reply: fact.reply,
            type: "doctor_answer",
            sessionContext: newCtx,
          }, { headers: CORS });
        }
      }

      return jsonResponse({
        reply: parsed.replyText || (parsed.language === "tr"
          ? "Hangi kliniğin doktorlarını öğrenmek istediğinizi belirtir misiniz?"
          : "Could you specify which clinic's doctors you'd like to learn about?"),
        type: "text",
        sessionContext: newCtx,
      }, { headers: CORS });
    }

    // --- GENERAL / FALLBACK ---
    // Never let the model claim a quote was sent unless backend already persisted it.
    if (
      isFeelinHealthy &&
      newCtx.leadStage !== "quote_request_created" &&
      typeof parsed.replyText === "string" &&
      /\b(teklif talebinizi ilettim|talebinizi ilettim|quote request (has been )?(sent|created|forwarded)|i('ve| have) (sent|forwarded|created) your quote)\b/i.test(
        parsed.replyText
      )
    ) {
      parsed.replyText =
        conversationLocale === "tr"
          ? "Tercihinizi not ettim. Teklif talebini kaydetmeden önce eksik bilgileri tamamlayıp size onay mesajı ileteceğim."
          : "I've noted your preference. To finalize the quote request I still need any missing details, then I'll confirm once it is saved.";
    }

    return jsonResponse({
      reply: parsed.replyText || (parsed.language === "tr"
        ? (isFeelinHealthy ? "Size nasıl yardımcı olabilirim? Hangi tedaviyi aradığınızı veya tercih ettiğiniz lokasyonu paylaşabilirsiniz." : "Size nasıl yardımcı olabilirim? Hangi tedaviyi aradığınızı, lokasyonunuzu veya bütçenizi paylaşabilirsiniz.")
        : (isFeelinHealthy ? "How can I help you? Share the treatment you're looking for or your preferred location." : "How can I help you? Share the treatment you're looking for, your preferred location, or budget.")),
      type: "text",
      sessionContext: newCtx,
      showClinicCards: parsed.showClinicCards === true,
    }, { headers: CORS });

  } catch (err: any) {
    const errorCode = err.code || "UNKNOWN_ERROR";
    console.error(`[matching-chat] [ALERT] Provider Error: ${errorCode}`, err.message);

    const { action, sessionContext } = requestBody;
    const ctx = sessionContext || {};
    const lang = ctx.language || (action?.locale) || "tr";
    const isTr = lang === "tr";
    const isFeelinHealthyFallback = slug === "feelinhealthy" || ctx.isGuestUser !== undefined;
    
    // SAFE DEGRADED MODE (Deterministic Fallback)
    // Preserves the user message and session, ensures no fake success is shown.
    ctx.processingMode = "degraded";

    if (action && action.type === "privacy_consent_response" && action.action === "accept") {
      return jsonResponse(
        { 
          reply: isTr 
            ? (isFeelinHealthyFallback ? "Onayınız alındı. Tercihinizi kaydettim. Kriterlerinize uyan klinikleri listeleyebilmemiz için adınızı soyadınızı, yaşınızı ve cinsiyetinizi paylaşabilir misiniz?" : "Onayınız alındı. Tercihinizi kaydettim. Size en uygun klinikleri hazırlarken birkaç ek bilgiye ihtiyacım var. Yaklaşık bütçeniz veya seyahat tarihiniz belli mi?")
            : (isFeelinHealthyFallback ? "Consent received. I've noted your preference. To prepare the most suitable clinic options for you, could you please share your full name, age, and gender?" : "Consent received. I've noted your preference. While I prepare the most suitable clinics, I need a few more details. Do you have an approximate budget or travel date in mind?"),
          type: "text",
          sessionContext: ctx
        },
        { status: 200, headers: CORS }
      );
    }

    return jsonResponse(
      { 
        reply: isTr 
          ? (isFeelinHealthyFallback ? "Talebinizi aldım. Kriterlerinize uyan klinikleri listeleyebilmemiz için adınızı soyadınızı, yaşınızı ve cinsiyetinizi paylaşabilir misiniz?" : "Talebinizi aldım. Size uygun klinikleri hazırlayabilmem için yaklaşık bütçenizi, tercih ettiğiniz tarihi ve dil ihtiyacınızı paylaşabilir misiniz?")
          : (isFeelinHealthyFallback ? "I've saved your request. To prepare the most suitable clinic options for you, could you please share your full name, age, and gender?" : "I've saved your request. To prepare suitable clinic options, could you share your approximate budget, preferred dates and language requirements?"), 
        type: "text",
        sessionContext: ctx
      },
      { status: 200, headers: CORS }
    );
  }
}
