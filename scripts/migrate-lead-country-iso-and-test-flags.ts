import * as admin from "firebase-admin";
import * as path from "path";
import * as dotenv from "dotenv";
import * as fs from "fs";
import { normalizeCountryToIso } from "../lib/agency/countryIso";
import { isKnownTestLead } from "../lib/agency/testLead";

const envLocal = path.resolve(process.cwd(), ".env.local");
if (fs.existsSync(envLocal)) dotenv.config({ path: envLocal });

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
const APPLY = process.argv.includes("--apply");

async function main() {
  const snap = await db.collection("agencies").doc(AGENCY_ID).collection("leads").get();
  let countryChanges = 0;
  let testMarks = 0;
  for (const doc of snap.docs) {
    const data = doc.data();
    const iso = normalizeCountryToIso(data.country);
    const markTest = isKnownTestLead({
      patientName: data.patientName,
      patientEmail: data.patientEmail,
      isTest: data.isTest,
      sourceUrl: data.sourceUrl,
    });
    const patch: Record<string, unknown> = {};
    if (iso && data.country !== iso) {
      patch.country = iso;
      patch.countryIso = iso;
      countryChanges++;
    }
    if (markTest && data.isTest !== true) {
      patch.isTest = true;
      testMarks++;
    }
    if (Object.keys(patch).length === 0) continue;
    console.log(`${APPLY ? "APPLY" : "DRY"} ${doc.id}`, patch);
    if (APPLY) await doc.ref.set({ ...patch, updatedAt: new Date().toISOString() }, { merge: true });
  }
  console.log(`countryChanges=${countryChanges} testMarks=${testMarks} apply=${APPLY}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
