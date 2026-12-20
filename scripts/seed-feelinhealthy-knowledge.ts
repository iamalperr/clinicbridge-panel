import * as admin from "firebase-admin";
import * as path from "path";
import * as dotenv from "dotenv";
import * as fs from "fs";
import { clinicMatchingCategories, formatCategoryLabel } from "../lib/agency/treatmentTaxonomy";

const envLocal = path.resolve(process.cwd(), ".env.local");
const envRegular = path.resolve(process.cwd(), ".env");
if (fs.existsSync(envLocal)) dotenv.config({ path: envLocal });
else if (fs.existsSync(envRegular)) dotenv.config({ path: envRegular });

if (!admin.apps.length) {
  const certBase64 = process.env.FIREBASE_SERVICE_ACCOUNT_BASE64;
  if (certBase64) {
    const certJson = Buffer.from(certBase64, "base64").toString("utf8");
    admin.initializeApp({ credential: admin.credential.cert(JSON.parse(certJson)) });
  } else if (process.env.FIREBASE_PROJECT_ID) {
    admin.initializeApp({
      credential: admin.credential.applicationDefault(),
      projectId: process.env.FIREBASE_PROJECT_ID,
    });
  } else {
    throw new Error("No Firebase credentials found");
  }
}
const db = admin.firestore();

const AGENCY_ID = process.env.FEELINHEALTHY_AGENCY_ID || "mFrKEjO9fNwUzbueW5rc";

const LOCATIONS = [
  { city: "İstanbul", slug: "istanbul", countryCode: "TR", blurb: "Istanbul is FeelinHealthy's main destination, with partner clinics on both the European and Anatolian sides." },
  { city: "Antalya", slug: "antalya", countryCode: "TR", blurb: "Antalya is a Mediterranean destination used by international patients for treatment and recovery." },
  { city: "İzmir", slug: "izmir", countryCode: "TR", blurb: "Izmir is an Aegean destination with partner clinics for selected treatments." },
  { city: "Fethiye", slug: "fethiye", countryCode: "TR", blurb: "Fethiye is a coastal destination in the Muğla region for patients who prefer that area." },
];

const DOCS: Array<{ id: string; knowledgeType: string; title: string; content: string }> = [
  {
    id: `${AGENCY_ID}_patient_process_quote_to_treatment`,
    knowledgeType: "patient_process",
    title: "How it works: from quote to treatment",
    content:
      "1) Patient becomes a free member and fills in basic information. 2) Creates a \"Treatment Card\" for each treatment and requests quotes from the clinics they choose. Several treatment cards and several clinics are allowed. 3) Clinics reply with a personal treatment plan and price. 4) When the patient approves one quote, the other quotes for that treatment are cancelled and only the approved clinic receives the patient's contact details. 5) The approved clinic sends a detailed plan: duration, cost, preparation, transfers and accommodation suggestions. 6) Clinics provide interpreters, nurses and care staff during treatment. If the patient wants two treatments in one trip, they should first discuss it with the clinic doing the main treatment.",
  },
  {
    id: `${AGENCY_ID}_faq_payments_prices`,
    knowledgeType: "faq",
    title: "Payments, prices and what is included",
    content:
      "FeelinHealthy never asks the patient for payment. All payments go directly to the hospital or clinic. The clinic may ask for a deposit to fix dates, depending on the institution. What a price includes (accommodation, transfers, medication, follow-up visits) is set by each clinic and written in its quote. Patients should confirm inclusions and possible extra costs with the clinic in writing after approving a quote. Cancellations and refunds are arranged directly with the clinic, so patients should check its conditions before paying a deposit. Partners never charge the patient any fee.",
  },
  {
    id: `${AGENCY_ID}_faq_bonus_referral`,
    knowledgeType: "faq",
    title: "Bonus and referral",
    content:
      "After treatment through FeelinHealthy, 2% of the amount paid is credited to the patient's account as Bonus (e.g. €200 on €10,000). To receive it, the patient uploads a clear photo of the clinic's invoice/receipt in the member panel. After the first treatment the patient gets a personal link. For each person who becomes a member through it and is treated, €50 is credited. Bonus can currently be used for the next treatment.",
  },
  {
    id: `${AGENCY_ID}_faq_privacy_data_sharing`,
    knowledgeType: "faq",
    title: "Privacy and data sharing",
    content:
      "Personal and health information is requested so doctors can evaluate the case and prepare a plan and quote. It is shared only with the clinics the patient requests quotes from. Contact details are shared only with the clinic whose quote the patient approves. Privacy policy: https://www.feelinhealthy.com/kvkk",
  },
  {
    id: `${AGENCY_ID}_faq_travel_language_insurance`,
    knowledgeType: "faq",
    title: "Travel, language, insurance, aftercare, complaints",
    content:
      "Hospitals and clinics usually arrange accommodation and transfers for international patients. Details depend on the clinic and treatment. Visa support, if any, usually comes from hospitals (invitation or treatment letter). Patients must check entry rules with their consulate. Clinics provide language support and interpreters on request. Some hospitals work with international insurers, so patients should check with their insurer and the hospital. Follow-up care after returning home is provided by the treating clinic, usually online or by phone. Patients should ask about it before treatment. Complaints go to the clinic first, and FeelinHealthy should also be informed. Poorly rated institutions can be removed.",
  },
];

function cityKey(raw: string): string {
  const s = String(raw || "").toLowerCase();
  if (s.includes("istanbul") || s.includes("i̇stanbul")) return "istanbul";
  if (s.includes("antalya") || s.includes("alanya")) return "antalya";
  if (s.includes("izmir") || s.includes("i̇zmir")) return "izmir";
  if (s.includes("fethiye")) return "fethiye";
  return s;
}

async function seed() {
  console.log(`Seeding knowledge for agency ${AGENCY_ID}`);

  const aboutSnap = await db
    .collection("knowledge_documents")
    .where("tenantId", "==", AGENCY_ID)
    .where("knowledgeType", "==", "about_agency")
    .limit(1)
    .get();
  if (!aboutSnap.empty) {
    console.log("About FeelinHealthy already exists — not duplicating.");
  }

  const clinicSnap = await db.collection("agencies").doc(AGENCY_ID).collection("clinics").get();
  const clinics = clinicSnap.docs.map((d) => ({ id: d.id, ...d.data() }));

  const batch = db.batch();

  for (let i = 0; i < LOCATIONS.length; i++) {
    const loc = LOCATIONS[i];
    const docId = `${AGENCY_ID}_${loc.slug}`;
    batch.set(
      db.collection("agency_locations").doc(docId),
      {
        agencyId: AGENCY_ID,
        city: loc.city,
        slug: loc.slug,
        countryCode: loc.countryCode,
        active: true,
        displayOrder: (i + 1) * 10,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

    const cats = new Set<string>();
    for (const clinic of clinics) {
      if (cityKey(String((clinic as any).location?.city || "")) !== loc.slug) continue;
      for (const cat of clinicMatchingCategories(clinic as any)) cats.add(formatCategoryLabel(cat, "en"));
    }
    const categoryLine =
      cats.size > 0
        ? `Partner clinics in this city currently list: ${Array.from(cats).sort().join(", ")}.`
        : "Partner clinic categories for this city are taken from live clinic records.";

    batch.set(
      db.collection("knowledge_documents").doc(`${AGENCY_ID}_destination_${loc.slug}`),
      {
        tenantId: AGENCY_ID,
        ownerType: "agency",
        ownerId: AGENCY_ID,
        knowledgeType: "destination",
        locationId: docId,
        title: `${loc.city} destination`,
        locale: "en",
        sourceType: "clinic_data",
        status: "active",
        content: `${loc.blurb} ${categoryLine}`,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
    console.log(`Location + destination: ${loc.city}`);
  }

  for (const doc of DOCS) {
    batch.set(
      db.collection("knowledge_documents").doc(doc.id),
      {
        tenantId: AGENCY_ID,
        ownerType: "agency",
        ownerId: AGENCY_ID,
        knowledgeType: doc.knowledgeType,
        title: doc.title,
        locale: "en",
        sourceType: "agency_policy",
        status: "active",
        content: doc.content,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
    console.log(`Document: ${doc.title}`);
  }

  await batch.commit();
  console.log("Seed committed.");
}

seed().catch((err) => {
  console.error("[FATAL]", err);
  process.exit(1);
});
