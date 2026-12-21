/**
 * Canonical treatment taxonomy for agency clinics and leads.
 * Matching uses category codes. Facility types are stored separately and never
 * treated as categories. UI labels come from this table — raw codes are not shown.
 */

export type TaxonomyLocale = "tr" | "en" | "de" | "nl" | "sv";

export type TreatmentCategoryCode =
  | "dental"
  | "hair_transplant"
  | "aesthetic_surgery"
  | "ivf"
  | "check_up"
  | "eye_treatments"
  | "oncology"
  | "stroke_rehab"
  | "cardiology"
  | "bone_marrow"
  | "other";

export type FacilityType =
  | "hospital"
  | "multi_specialty_hospital"
  | "eye_hospital"
  | "rehab_center"
  | "specialty_clinic"
  | "dental_clinic"
  | "medical_center"
  | "clinic";

type Labels = Record<TaxonomyLocale, string>;

export const CATEGORY_LABELS: Record<TreatmentCategoryCode, Labels> = {
  dental: { tr: "Diş Tedavisi", en: "Dental", de: "Zahnmedizin", nl: "Tandheelkunde", sv: "Tandvård" },
  hair_transplant: { tr: "Saç Ekimi", en: "Hair Transplant", de: "Haartransplantation", nl: "Haartransplantatie", sv: "Hårtransplantation" },
  aesthetic_surgery: { tr: "Estetik Cerrahi", en: "Aesthetic Surgery", de: "Ästhetische Chirurgie", nl: "Esthetische chirurgie", sv: "Estetisk kirurgi" },
  ivf: { tr: "Tüp Bebek (IVF)", en: "IVF", de: "Kinderwunsch (IVF)", nl: "IVF", sv: "IVF" },
  check_up: { tr: "Check-Up", en: "Check-Up", de: "Check-up", nl: "Check-up", sv: "Hälsokontroll" },
  eye_treatments: { tr: "Göz Tedavisi", en: "Eye Treatments", de: "Augenheilkunde", nl: "Oogheelkunde", sv: "Ögonvård" },
  oncology: { tr: "Onkoloji", en: "Oncology", de: "Onkologie", nl: "Oncologie", sv: "Onkologi" },
  stroke_rehab: { tr: "İnme Rehabilitasyonu", en: "Stroke Rehabilitation", de: "Schlaganfall-Rehabilitation", nl: "Beroerte-revalidatie", sv: "Strokerehabilitering" },
  cardiology: { tr: "Kardiyoloji", en: "Cardiology", de: "Kardiologie", nl: "Cardiologie", sv: "Kardiologi" },
  bone_marrow: { tr: "Kemik İliği", en: "Bone Marrow", de: "Knochenmark", nl: "Beenmerg", sv: "Benmärg" },
  other: { tr: "Diğer", en: "Other", de: "Sonstiges", nl: "Overig", sv: "Övrigt" },
};

export const SUB_TREATMENT_LABELS: Record<string, Labels & { category: TreatmentCategoryCode }> = {
  implant: { category: "dental", tr: "İmplant", en: "Implant", de: "Implantat", nl: "Implantaat", sv: "Implantat" },
  crown: { category: "dental", tr: "Kaplama", en: "Crown", de: "Krone", nl: "Kroon", sv: "Krona" },
  veneers: { category: "dental", tr: "Lamina", en: "Veneers", de: "Veneers", nl: "Facings", sv: "Skalfasader" },
  hollywood_smile: { category: "dental", tr: "Hollywood Gülüşü", en: "Hollywood Smile", de: "Hollywood-Smile", nl: "Hollywood-glimlach", sv: "Hollywood-leende" },
  whitening_and_cleaning: { category: "dental", tr: "Beyazlatma ve Temizlik", en: "Whitening and Cleaning", de: "Bleaching und Reinigung", nl: "Bleken en reinigen", sv: "Bleking och rengöring" },
  dentures: { category: "dental", tr: "Protez", en: "Dentures", de: "Zahnersatz", nl: "Kunstgebit", sv: "Tandprotes" },
  orthodontics: { category: "dental", tr: "Ortodonti", en: "Orthodontics", de: "Kieferorthopädie", nl: "Orthodontie", sv: "Ortodonti" },
  root_canal: { category: "dental", tr: "Kanal Tedavisi", en: "Root Canal", de: "Wurzelbehandlung", nl: "Wortelkanaalbehandeling", sv: "Rotbehandling" },
  anesthesia: { category: "dental", tr: "Anestezi", en: "Anesthesia", de: "Anästhesie", nl: "Anesthesie", sv: "Anestesi" },
  dental_aesthetics: { category: "dental", tr: "Diş Estetiği", en: "Dental Aesthetics", de: "Zahnästhetik", nl: "Tandheelkundige esthetiek", sv: "Tandestetik" },
  rhinoplasty: { category: "aesthetic_surgery", tr: "Burun Estetiği", en: "Rhinoplasty", de: "Nasenkorrektur", nl: "Neuscorrectie", sv: "Näsoperation" },
  rhinoplasti: { category: "aesthetic_surgery", tr: "Burun Estetiği", en: "Rhinoplasty", de: "Nasenkorrektur", nl: "Neuscorrectie", sv: "Näsoperation" },
  breast_surgery: { category: "aesthetic_surgery", tr: "Meme Cerrahisi", en: "Breast Surgery", de: "Brustchirurgie", nl: "Borstchirurgie", sv: "Bröstkirurgi" },
  liposuction: { category: "aesthetic_surgery", tr: "Liposuction", en: "Liposuction", de: "Fettabsaugung", nl: "Liposuctie", sv: "Fettsugning" },
  tummy_tuck: { category: "aesthetic_surgery", tr: "Karın Germe", en: "Tummy Tuck", de: "Bauchdeckenstraffung", nl: "Buikwandcorrectie", sv: "Bukplastik" },
  facelift: { category: "aesthetic_surgery", tr: "Yüz Germe", en: "Facelift", de: "Facelift", nl: "Facelift", sv: "Ansiktslyft" },
  bbl: { category: "aesthetic_surgery", tr: "BBL", en: "BBL", de: "BBL", nl: "BBL", sv: "BBL" },
  butt_aesthetics: { category: "aesthetic_surgery", tr: "Popo Estetiği", en: "Buttock Aesthetics", de: "Gesäßästhetik", nl: "Bilesthetiek", sv: "Sätesestetik" },
  facial_aesthetics: { category: "aesthetic_surgery", tr: "Yüz Estetiği", en: "Facial Aesthetics", de: "Gesichtsästhetik", nl: "Gezichtsesthetiek", sv: "Ansiktsestetik" },
  body_aesthetics: { category: "aesthetic_surgery", tr: "Vücut Estetiği", en: "Body Aesthetics", de: "Körperästhetik", nl: "Lichaamsesthetiek", sv: "Kroppsestetik" },
  plastic_surgery: { category: "aesthetic_surgery", tr: "Plastik Cerrahi", en: "Plastic Surgery", de: "Plastische Chirurgie", nl: "Plastische chirurgie", sv: "Plastikkirurgi" },
  fue: { category: "hair_transplant", tr: "FUE", en: "FUE", de: "FUE", nl: "FUE", sv: "FUE" },
  dhi: { category: "hair_transplant", tr: "DHI", en: "DHI", de: "DHI", nl: "DHI", sv: "DHI" },
  beard: { category: "hair_transplant", tr: "Sakal Ekimi", en: "Beard Transplant", de: "Barttransplantation", nl: "Baardtransplantatie", sv: "Skäggtransplantation" },
  eyebrow: { category: "hair_transplant", tr: "Kaş Ekimi", en: "Eyebrow Transplant", de: "Augenbrauentransplantation", nl: "Wenkbrauwtransplantatie", sv: "Ögonbrynstransplantation" },
};

const FACILITY_ALIASES: Record<string, FacilityType> = {
  hospital: "hospital",
  multi_specialty_hospital: "multi_specialty_hospital",
  eye_hospital: "eye_hospital",
  rehabilitation_center: "rehab_center",
  rehab_center: "rehab_center",
  specialty_clinic: "specialty_clinic",
  dental_clinic: "dental_clinic",
  medical: "medical_center",
  multi_specialty_medical_center: "medical_center",
  medical_center: "medical_center",
  clinic: "clinic",
};

const CATEGORY_ALIASES: Record<string, TreatmentCategoryCode> = {
  dental: "dental",
  dis: "dental",
  hair_transplant: "hair_transplant",
  sac_ekimi: "hair_transplant",
  aesthetic_surgery: "aesthetic_surgery",
  aesthetic_plastic_reconstructive_surgery: "aesthetic_surgery",
  ivf: "ivf",
  check_up: "check_up",
  checkup: "check_up",
  eye_treatments: "eye_treatments",
  ophthalmology: "eye_treatments",
  oncology: "oncology",
  stroke_rehab: "stroke_rehab",
  stroke_rehabilitation: "stroke_rehab",
  cardiology: "cardiology",
  cardiology_cardiovascular_surgery: "cardiology",
  bone_marrow: "bone_marrow",
  bone_marrow_stem_cell_transplantation: "bone_marrow",
  other: "other",
  diger: "other",
};

const DROP_CODES = new Set(["general", ""]);

/** NFC plus Turkish dotted-capital repair: i + combining dot (U+0307) becomes i. */
export function normalizeTaxonomyToken(raw: string): string {
  return String(raw || "")
    .normalize("NFC")
    .replace(/\u0130/g, "i")
    .replace(/i\u0307/g, "i")
    .replace(/\u0307/g, "")
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .trim()
    .replace(/[\s-]+/g, "_");
}

export function isFacilityTypeCode(raw: string): boolean {
  return Boolean(FACILITY_ALIASES[normalizeTaxonomyToken(raw)]);
}

export function facilityTypeFromCode(raw: string): FacilityType | null {
  return FACILITY_ALIASES[normalizeTaxonomyToken(raw)] || null;
}

function localeOf(locale?: string | null): TaxonomyLocale {
  const code = String(locale || "tr").slice(0, 2).toLowerCase();
  if (code === "en" || code === "de" || code === "nl" || code === "sv" || code === "tr") return code;
  return "en";
}

/** Localized label. Unknown codes never leak to the UI. */
export function formatCategoryLabel(raw: string | null | undefined, locale?: string | null): string {
  const mapped = mapTreatmentText(raw || "");
  const code = mapped.category || "other";
  return CATEGORY_LABELS[code][localeOf(locale)];
}

export function formatSubTreatmentLabel(raw: string | null | undefined, locale?: string | null): string | null {
  if (!raw) return null;
  const mapped = mapTreatmentText(raw);
  if (!mapped.subTreatment) return null;
  return SUB_TREATMENT_LABELS[mapped.subTreatment]?.[localeOf(locale)] || null;
}

export interface MappedTreatment {
  category: TreatmentCategoryCode | null;
  subTreatment: string | null;
  facilityType: FacilityType | null;
  drop: boolean;
}

const FREE_TEXT: Array<{ pattern: RegExp; category: TreatmentCategoryCode; subTreatment?: string }> = [
  { pattern: /zahnimplantat|tandimplantaat|tandimplantat|dental implant|diş implant|dis implant|implant/i, category: "dental", subTreatment: "implant" },
  { pattern: /diş tedavi|dis tedavi|dental treatment|zahnbehandlung/i, category: "dental" },
  { pattern: /neus\s*correctie|rhinoplast|burun/i, category: "aesthetic_surgery", subTreatment: "rhinoplasty" },
  { pattern: /haartransplant|hårtransplant|sac ekimi|saç ekimi|fue|dhi/i, category: "hair_transplant" },
  { pattern: /hollywood/i, category: "dental", subTreatment: "hollywood_smile" },
  { pattern: /veneer|lamina|facing/i, category: "dental", subTreatment: "veneers" },
  { pattern: /krone|kroon|krona|kaplama|\bcrown\b/i, category: "dental", subTreatment: "crown" },
];

export function mapTreatmentText(raw: string | null | undefined): MappedTreatment {
  const token = normalizeTaxonomyToken(raw || "");
  if (!token || DROP_CODES.has(token)) {
    return { category: null, subTreatment: null, facilityType: null, drop: true };
  }
  const facility = FACILITY_ALIASES[token];
  if (facility) return { category: null, subTreatment: null, facilityType: facility, drop: false };

  const SUB_ALIASES: Record<string, string> = {
    dental_implant: "implant",
    laminate_veneer: "veneers",
    zirconium_crown: "crown",
    zirconium_crowns: "crown",
  };
  const subKey = token === "rhinoplasti" ? "rhinoplasty" : (SUB_ALIASES[token] || token);
  const sub = SUB_TREATMENT_LABELS[subKey];
  if (sub) return { category: sub.category, subTreatment: subKey, facilityType: null, drop: false };

  const alias = CATEGORY_ALIASES[token];
  if (alias) return { category: alias, subTreatment: null, facilityType: null, drop: false };

  const text = String(raw || "");
  for (const rule of FREE_TEXT) {
    if (rule.pattern.test(text) || rule.pattern.test(token.replace(/_/g, " "))) {
      return { category: rule.category, subTreatment: rule.subTreatment || null, facilityType: null, drop: false };
    }
  }
  return { category: null, subTreatment: null, facilityType: null, drop: false };
}

export interface NormalizedClinicTaxonomy {
  categories: TreatmentCategoryCode[];
  treatmentCategories: TreatmentCategoryCode[];
  subTreatments: string[];
  facilityType: FacilityType | null;
}

/** Split mixed category lists into matching categories, sub-treatments and facility type. */
export function normalizeClinicTaxonomy(input: {
  treatmentCategories?: unknown;
  categories?: unknown;
  subTreatments?: unknown;
  facilityType?: unknown;
  treatments?: unknown;
}): NormalizedClinicTaxonomy {
  const categories: TreatmentCategoryCode[] = [];
  const subTreatments: string[] = [];
  let facilityType: FacilityType | null =
    typeof input.facilityType === "string" ? facilityTypeFromCode(input.facilityType) : null;

  const pushCategory = (code: TreatmentCategoryCode) => {
    if (!categories.includes(code)) categories.push(code);
  };
  const pushSub = (code: string) => {
    if (!subTreatments.includes(code)) subTreatments.push(code);
  };

  const sources = [input.categories, input.treatmentCategories, input.treatments, input.subTreatments];
  for (const source of sources) {
    if (!Array.isArray(source)) continue;
    for (const item of source) {
      const mapped = mapTreatmentText(String(item ?? ""));
      if (mapped.drop) continue;
      if (mapped.facilityType) {
        if (!facilityType) facilityType = mapped.facilityType;
        continue;
      }
      if (mapped.category) pushCategory(mapped.category);
      if (mapped.subTreatment) pushSub(mapped.subTreatment);
    }
  }

  return {
    categories,
    treatmentCategories: categories,
    subTreatments,
    facilityType,
  };
}

/** Categories used by matching. Prefers categories[], falls back to treatmentCategories. */
export function clinicMatchingCategories(clinic: {
  categories?: unknown;
  treatmentCategories?: unknown;
}): string[] {
  const preferred = Array.isArray(clinic.categories) && clinic.categories.length > 0
    ? clinic.categories
    : clinic.treatmentCategories;
  return normalizeClinicTaxonomy({ treatmentCategories: preferred }).categories;
}

const HOSPITAL_BRANCH_LABEL: Record<TaxonomyLocale, (count: number) => string> = {
  tr: (count) => `Hastane · ${count} branş`,
  en: (count) => `Hospital · ${count} specialties`,
  de: (count) => `Krankenhaus · ${count} Fachbereiche`,
  nl: (count) => `Ziekenhuis · ${count} specialismen`,
  sv: (count) => `Sjukhus · ${count} specialiteter`,
};

function isHospitalFacility(facilityType: FacilityType | null): boolean {
  return facilityType === "hospital" || facilityType === "multi_specialty_hospital";
}

function clinicNameLooksLikeHospital(name?: unknown): boolean {
  return /\b(hospital|hastane|hastanesi)\b/i.test(String(name || ""));
}

/** Card label prefers the requested category when the clinic actually offers it. */
export function formatClinicMatchCategoryLabel(
  clinic: {
    categories?: unknown;
    treatmentCategories?: unknown;
    facilityType?: unknown;
    clinicName?: unknown;
    name?: unknown;
  },
  requestedCategory?: string | null,
  locale?: string | null
): string {
  const taxonomy = normalizeClinicTaxonomy(clinic);
  const cats = taxonomy.categories.filter((code) => code !== "other");
  const requested = mapTreatmentText(requestedCategory || "").category;
  if (requested && requested !== "other" && cats.includes(requested)) {
    return formatCategoryLabel(requested, locale);
  }
  const hospitalLike =
    isHospitalFacility(taxonomy.facilityType) ||
    clinicNameLooksLikeHospital(clinic.clinicName || clinic.name);
  if (hospitalLike && cats.length > 1) {
    return HOSPITAL_BRANCH_LABEL[localeOf(locale)](cats.length);
  }
  return formatCategoryLabel(cats[0] || "other", locale);
}
