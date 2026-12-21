/**
 * Match clinic doctors to the requested treatment and keep card titles unique.
 */

import { normalizeClinicTaxonomy, SUB_TREATMENT_LABELS } from "./treatmentTaxonomy";
import { resolveDoctorDisplayName } from "./clinicFactGrounding";

const TITLE_TOKEN =
  /^(prof\.?|doç\.?|doc\.?|op\.?|uzm\.?|dt\.?|dr\.?|dds|md)\s+/i;

const CATEGORY_KEYWORDS: Record<string, string[]> = {
  aesthetic_surgery: [
    "aesthetic",
    "estetik",
    "plastic",
    "plastik",
    "plastische",
    "reconstructive",
    "rekonstruktif",
    "rhinoplasty",
    "rinoplasti",
    "burun",
    "neuscorrectie",
    "kbb",
    "ent",
    "kulak burun",
    "otolaryng",
  ],
  dental: ["dental", "diş", "dis ", "dentist", "implant", "orthodont", "ortodont"],
  hair_transplant: ["hair", "saç", "sac ekim", "fue", "dhi", "transplant"],
  ivf: ["ivf", "tüp bebek", "tup bebek", "fertility", "üreme", "ureme"],
  eye_treatments: ["eye", "göz", "goz", "ophthal", "oftalm"],
  cardiology: ["cardio", "kardiyo", "kalp"],
  oncology: ["oncol", "onkolo"],
  bone_marrow: ["bone marrow", "kemik iliği", "kemik iligi", "hematol"],
  check_up: ["check-up", "check up", "checkup", "internal medicine", "dahiliye"],
  stroke_rehab: ["stroke", "inme", "rehab", "nörolo", "noro lo", "norolo"],
};

const SUB_KEYWORDS: Record<string, string[]> = {
  rhinoplasty: [
    "rhinoplasty",
    "rinoplasti",
    "burun",
    "neuscorrectie",
    "nasenkorrektur",
    "näsoperation",
    "plastic",
    "plastik",
    "kbb",
    "ent",
    "kulak burun",
    "otolaryng",
  ],
};

function normalizeText(value: unknown): string {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ı/g, "i")
    .trim();
}

export function doctorSearchBlob(doctor: any): string {
  return normalizeText(
    [
      ...(Array.isArray(doctor?.treatmentCategories) ? doctor.treatmentCategories : []),
      ...(Array.isArray(doctor?.subTreatments) ? doctor.subTreatments : []),
      ...(Array.isArray(doctor?.highlightedTreatments) ? doctor.highlightedTreatments : []),
      ...(Array.isArray(doctor?.expertiseAreas) ? doctor.expertiseAreas : []),
      ...(Array.isArray(doctor?.specialties) ? doctor.specialties : []),
      doctor?.specialty,
      doctor?.title,
      doctor?.department,
      doctor?.branch,
    ]
      .filter(Boolean)
      .join(" ")
  );
}

export function treatmentMatchKeywords(
  category?: string | null,
  subTreatment?: string | null
): string[] {
  const keys = new Set<string>();
  const sub = String(subTreatment || "").trim().toLowerCase();
  const cat = String(category || "").trim().toLowerCase();
  if (sub) {
    keys.add(sub.replace(/_/g, " "));
    for (const keyword of SUB_KEYWORDS[sub] || []) keys.add(normalizeText(keyword));
    const labels = SUB_TREATMENT_LABELS[sub];
    if (labels) {
      keys.add(normalizeText(labels.tr));
      keys.add(normalizeText(labels.en));
    }
  }
  if (cat) {
    keys.add(cat.replace(/_/g, " "));
    for (const keyword of CATEGORY_KEYWORDS[cat] || []) keys.add(normalizeText(keyword));
  }
  return Array.from(keys).filter((key) => key.length >= 3);
}

function blobHasKeyword(blob: string, keyword: string): boolean {
  if (!keyword) return false;
  if (keyword.length <= 3) {
    return new RegExp(`(?:^|[^a-z0-9])${keyword}(?:$|[^a-z0-9])`, "i").test(blob);
  }
  return blob.includes(keyword);
}

export function doctorMatchesTreatment(
  doctor: any,
  category?: string | null,
  subTreatment?: string | null
): boolean {
  if (!category && !subTreatment) return true;
  const blob = doctorSearchBlob(doctor);
  const taxonomy = normalizeClinicTaxonomy({
    treatmentCategories: doctor?.treatmentCategories,
    subTreatments: doctor?.subTreatments,
  });
  const wantCat = String(category || "").trim().toLowerCase();
  const wantSub = String(subTreatment || "").trim().toLowerCase();
  if (wantSub && taxonomy.subTreatments.includes(wantSub)) return true;
  if (treatmentMatchKeywords(category, subTreatment).some((keyword) => blobHasKeyword(blob, keyword))) {
    return true;
  }
  const specialtyText = normalizeText(
    [
      doctor?.specialty,
      ...(Array.isArray(doctor?.expertiseAreas) ? doctor.expertiseAreas : []),
      ...(Array.isArray(doctor?.specialties) ? doctor.specialties : []),
    ]
      .filter(Boolean)
      .join(" ")
  );
  // Category tags alone are not enough when the doctor has an unrelated specialty.
  if (!specialtyText && wantCat && taxonomy.categories.includes(wantCat as any)) return true;
  return false;
}

export function selectDoctorsForTreatment(
  doctors: any[],
  category?: string | null,
  subTreatment?: string | null
): any[] {
  const list = Array.isArray(doctors) ? doctors : [];
  if (!category && !subTreatment) return list;
  return list.filter((doctor) => doctorMatchesTreatment(doctor, category, subTreatment));
}

export function collapseRepeatedDoctorTitles(value: string): string {
  let next = String(value || "").trim();
  const seen = new Set<string>();
  const kept: string[] = [];
  while (TITLE_TOKEN.test(next)) {
    const match = next.match(TITLE_TOKEN);
    if (!match) break;
    const token = match[1].replace(/\.$/, "").toLowerCase();
    next = next.slice(match[0].length).trim();
    if (seen.has(token)) continue;
    seen.add(token);
    kept.push(match[1].endsWith(".") || match[1].length <= 3 ? `${match[1].replace(/\.$/, "")}.` : match[1]);
  }
  return [...kept, next].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
}

export function formatDoctorCardIdentity(doctor: any): { title: string; fullName: string } {
  const rawName = collapseRepeatedDoctorTitles(resolveDoctorDisplayName(doctor));
  const rawTitle = collapseRepeatedDoctorTitles(String(doctor?.title || "").trim());
  if (!rawTitle) return { title: "", fullName: rawName };
  const nameNorm = normalizeText(rawName);
  const titleNorm = normalizeText(rawTitle);
  if (nameNorm.startsWith(titleNorm)) {
    return { title: "", fullName: rawName };
  }
  return { title: rawTitle, fullName: rawName };
}

export function buildClinicDoctorMatch(input: {
  doctors: any[];
  category?: string | null;
  subTreatment?: string | null;
  displayLimit?: number;
}): {
  hasRelevantDoctors: boolean;
  relevantDoctorCount: number;
  displayedDoctorCount: number;
  matchBasis: "treatment" | "none";
  doctors: Array<Record<string, unknown>>;
} {
  const relevant = selectDoctorsForTreatment(input.doctors, input.category, input.subTreatment);
  const limit = input.displayLimit ?? 2;
  return {
    hasRelevantDoctors: relevant.length > 0,
    relevantDoctorCount: relevant.length,
    displayedDoctorCount: Math.min(limit, relevant.length),
    matchBasis: relevant.length > 0 ? "treatment" : "none",
    doctors: relevant.map((doctor) => {
      const identity = formatDoctorCardIdentity(doctor);
      return {
        id: doctor.id,
        fullName: identity.fullName,
        title: identity.title,
        specialty:
          doctor.specialty ||
          (Array.isArray(doctor.expertiseAreas) && doctor.expertiseAreas.length > 0
            ? doctor.expertiseAreas[0]
            : ""),
        languages: doctor.supportedLanguages || [],
        photoUrl: doctor.photoUrl || null,
        experienceYears: doctor.experienceYears || null,
        education: doctor.education || null,
        shortBio: doctor.shortBio || null,
        treatmentCategories: doctor.treatmentCategories || [],
        subTreatments: doctor.subTreatments || [],
      };
    }),
  };
}
