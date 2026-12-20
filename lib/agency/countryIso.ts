/**
 * Store patient country as ISO 3166-1 alpha-2. Display by UI language.
 */

const NAME_TO_ISO: Record<string, string> = {
  germany: "DE",
  almanya: "DE",
  deutschland: "DE",
  de: "DE",
  uk: "GB",
  "united kingdom": "GB",
  "great britain": "GB",
  england: "GB",
  ingiltere: "GB",
  "i̇ngiltere": "GB",
  britain: "GB",
  gb: "GB",
  spain: "ES",
  ispanya: "ES",
  "i̇spanya": "ES",
  espana: "ES",
  españa: "ES",
  es: "ES",
  netherlands: "NL",
  holland: "NL",
  hollanda: "NL",
  nederland: "NL",
  nl: "NL",
  sweden: "SE",
  isvec: "SE",
  sverige: "SE",
  zweden: "SE",
  "i̇sveç": "SE",
  se: "SE",
  turkey: "TR",
  turkiye: "TR",
  "türkiye": "TR",
  tr: "TR",
  france: "FR",
  fransa: "FR",
  fr: "FR",
  italy: "IT",
  italya: "IT",
  it: "IT",
  belgium: "BE",
  belcika: "BE",
  "belçika": "BE",
  be: "BE",
  austria: "AT",
  avusturya: "AT",
  at: "AT",
  switzerland: "CH",
  isvicre: "CH",
  "isviçre": "CH",
  ch: "CH",
  usa: "US",
  "united states": "US",
  "united states of america": "US",
  abd: "US",
  us: "US",
  ireland: "IE",
  irlanda: "IE",
  ie: "IE",
  norway: "NO",
  norvec: "NO",
  "norveç": "NO",
  no: "NO",
  denmark: "DK",
  danimarka: "DK",
  dk: "DK",
  poland: "PL",
  polonya: "PL",
  pl: "PL",
  romania: "RO",
  romanya: "RO",
  ro: "RO",
  russia: "RU",
  rusya: "RU",
  ru: "RU",
  ukraine: "UA",
  ukrayna: "UA",
  ua: "UA",
  "saudi arabia": "SA",
  "suudi arabistan": "SA",
  sa: "SA",
  uae: "AE",
  "united arab emirates": "AE",
  bae: "AE",
  ae: "AE",
  canada: "CA",
  kanada: "CA",
  ca: "CA",
  australia: "AU",
  avustralya: "AU",
  au: "AU",
  estonia: "EE",
  estonya: "EE",
  ee: "EE",
};

const ISO_LABELS: Record<string, { tr: string; en: string; de: string; nl: string; sv: string }> = {
  DE: { tr: "Almanya", en: "Germany", de: "Deutschland", nl: "Duitsland", sv: "Tyskland" },
  GB: { tr: "İngiltere", en: "United Kingdom", de: "Vereinigtes Königreich", nl: "Verenigd Koninkrijk", sv: "Storbritannien" },
  ES: { tr: "İspanya", en: "Spain", de: "Spanien", nl: "Spanje", sv: "Spanien" },
  NL: { tr: "Hollanda", en: "Netherlands", de: "Niederlande", nl: "Nederland", sv: "Nederländerna" },
  SE: { tr: "İsveç", en: "Sweden", de: "Schweden", nl: "Zweden", sv: "Sverige" },
  TR: { tr: "Türkiye", en: "Turkey", de: "Türkei", nl: "Turkije", sv: "Turkiet" },
  FR: { tr: "Fransa", en: "France", de: "Frankreich", nl: "Frankrijk", sv: "Frankrike" },
  IT: { tr: "İtalya", en: "Italy", de: "Italien", nl: "Italië", sv: "Italien" },
  BE: { tr: "Belçika", en: "Belgium", de: "Belgien", nl: "België", sv: "Belgien" },
  AT: { tr: "Avusturya", en: "Austria", de: "Österreich", nl: "Oostenrijk", sv: "Österrike" },
  CH: { tr: "İsviçre", en: "Switzerland", de: "Schweiz", nl: "Zwitserland", sv: "Schweiz" },
  US: { tr: "ABD", en: "United States", de: "USA", nl: "Verenigde Staten", sv: "USA" },
  IE: { tr: "İrlanda", en: "Ireland", de: "Irland", nl: "Ierland", sv: "Irland" },
  NO: { tr: "Norveç", en: "Norway", de: "Norwegen", nl: "Noorwegen", sv: "Norge" },
  DK: { tr: "Danimarka", en: "Denmark", de: "Dänemark", nl: "Denemarken", sv: "Danmark" },
  PL: { tr: "Polonya", en: "Poland", de: "Polen", nl: "Polen", sv: "Polen" },
  RO: { tr: "Romanya", en: "Romania", de: "Rumänien", nl: "Roemenië", sv: "Rumänien" },
  RU: { tr: "Rusya", en: "Russia", de: "Russland", nl: "Rusland", sv: "Ryssland" },
  UA: { tr: "Ukrayna", en: "Ukraine", de: "Ukraine", nl: "Oekraïne", sv: "Ukraina" },
  SA: { tr: "Suudi Arabistan", en: "Saudi Arabia", de: "Saudi-Arabien", nl: "Saoedi-Arabië", sv: "Saudiarabien" },
  AE: { tr: "BAE", en: "United Arab Emirates", de: "VAE", nl: "VAE", sv: "Förenade Arabemiraten" },
  CA: { tr: "Kanada", en: "Canada", de: "Kanada", nl: "Canada", sv: "Kanada" },
  AU: { tr: "Avustralya", en: "Australia", de: "Australien", nl: "Australië", sv: "Australien" },
  EE: { tr: "Estonya", en: "Estonia", de: "Estland", nl: "Estland", sv: "Estland" },
};

function foldCountry(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize("NFC")
    .replace(/i̇/g, "i");
}

export function normalizeCountryToIso(raw?: string | null): string {
  const value = String(raw || "").trim();
  if (!value || value.toLowerCase() === "unknown") return "ZZ";
  const mapped = NAME_TO_ISO[foldCountry(value)];
  if (mapped) return mapped;
  if (/^[A-Za-z]{2}$/.test(value)) return value.toUpperCase();
  return value;
}

export function formatCountryLabel(raw?: string | null, locale: string = "tr"): string {
  const iso = normalizeCountryToIso(raw);
  const labels = ISO_LABELS[iso];
  if (!labels) return String(raw || iso || "");
  const lang = locale.toLowerCase().slice(0, 2);
  if (lang === "en" || lang === "de" || lang === "nl" || lang === "sv") return labels[lang];
  return labels.tr;
}

export function isIsoCountryCode(value?: string | null): boolean {
  return /^[A-Z]{2}$/.test(String(value || ""));
}
