/**
 * Detects assistant replies that admit the clinic knowledge base had no answer
 * ("I do not have verified information…", "doğrulanmış bir bilgim bulunmuyor…").
 *
 * Such turns must not be logged as "Başarılı Yanıtlandı": the patient's question was
 * not answered, and the clinic needs to add the missing information (needsTraining).
 */
const KNOWLEDGE_GAP_PATTERNS: RegExp[] = [
  // TR
  /doğrulanmış (?:bir |spesifik )*(?:[\p{L} ]{0,30})?bilgi(?:m|ye)? (?:bulunmuyor|yok|sahip değilim)/iu,
  /doğrulanmış klinik bilgilerim arasında bulunmuyor/iu,
  /(?:güvenilir şekilde )?doğrulayamıyorum/iu,
  /(?:bilgiye|bilgilere) (?:şu an(?: için)? )?erişimim (?:yok|bulunmuyor)/iu,
  // EN
  /do not have verified information/i,
  /don't have verified information/i,
  /cannot reliably verify/i,
  /not (?:currently )?available in my (?:verified|confirmed) clinic/i,
  // DE
  /keine bestätigte Information/i,
  /nicht in meinen bestätigten Klinikangaben/i,
  /nicht zuverlässig bestätigen/i,
  // NL
  /niet betrouwbaar bevestigen/i,
  /geen geverifieerde informatie/i,
  // SV
  /inte tillförlitligt bekräfta/i,
  /ingen verifierad information/i,
  // EN agency copy
  /cannot reliably verify this information/i,
];

export function isKnowledgeGapReply(reply: string | null | undefined): boolean {
  const text = String(reply || "");
  if (!text) return false;
  return KNOWLEDGE_GAP_PATTERNS.some((re) => re.test(text));
}
