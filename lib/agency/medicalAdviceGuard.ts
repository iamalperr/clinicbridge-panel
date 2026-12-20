/**
 * FeelinHealthy: no diagnosis, suitability, or medical advice.
 */

const MEDICAL_PATTERNS = [
  /uygun muyum/i,
  /uygun musun/i,
  /am i (a )?(good )?candidate/i,
  /am i eligible/i,
  /do i qualify/i,
  /teşhis/i,
  /teshis/i,
  /diagnos/i,
  /what('s| is) wrong with me/i,
  /neyim var/i,
  /hangi tedavi bana/i,
  /which treatment (should|do) i/i,
  /should i (get|have) (surgery|an operation)/i,
  /ameliyat olmali miyim/i,
  /ameliyat olmalı mıyım/i,
];

export function isMedicalAdviceQuestion(message?: string | null): boolean {
  const text = String(message || "").trim();
  if (!text) return false;
  return MEDICAL_PATTERNS.some((re) => re.test(text));
}

export function medicalAdviceHandoffReply(locale: string = "tr"): string {
  const lang = locale.toLowerCase().slice(0, 2);
  if (lang === "en") {
    return "Doctors evaluate suitability at the quote stage. I cannot give a diagnosis or say whether a treatment is right for you. If you want, I can connect you with a person from the team.";
  }
  if (lang === "de") {
    return "Die Eignung prüfen die Ärztinnen und Ärzte in der Angebotsphase. Ich kann keine Diagnose stellen. Wenn Sie möchten, verbinde ich Sie mit einem Menschen aus dem Team.";
  }
  if (lang === "nl") {
    return "Artsen beoordelen de geschiktheid in de offertefase. Ik kan geen diagnose stellen. Als u wilt, verbind ik u met iemand van het team.";
  }
  if (lang === "sv") {
    return "Läkare bedömer lämplighet i offertfasen. Jag kan inte ställa en diagnos. Om du vill kan jag koppla dig till en person i teamet.";
  }
  return "Doktorlar uygunluğu teklif aşamasında değerlendirir. Teşhis koyamam ve bir tedavinin sizin için doğru olup olmadığını söyleyemem. İsterseniz sizi ekibimizden bir kişiye bağlayabilirim.";
}
