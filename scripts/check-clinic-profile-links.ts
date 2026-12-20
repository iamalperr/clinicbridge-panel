import * as admin from "firebase-admin";
import * as path from "path";
import * as dotenv from "dotenv";
import * as fs from "fs";
import { canonicalFeelinHealthyProfileUrl } from "../lib/agency/profileLink";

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

async function headStatus(url: string): Promise<number> {
  try {
    const res = await fetch(url, { method: "HEAD", redirect: "follow" });
    if (res.status === 405 || res.status === 403) {
      const getRes = await fetch(url, { method: "GET", redirect: "follow" });
      return getRes.status;
    }
    return res.status;
  } catch {
    return 0;
  }
}

async function main() {
  const snap = await db.collection("agencies").doc(AGENCY_ID).collection("clinics").get();
  const broken: Array<{ id: string; name: string; url: string; status: number }> = [];

  for (const doc of snap.docs) {
    const data = doc.data();
    const url = canonicalFeelinHealthyProfileUrl({
      profileUrl: data.profileUrl,
      clinicSlug: data.clinicSlug,
      clinicName: data.clinicName,
      id: doc.id,
    });
    if (!url) {
      console.log(`NO_URL ${doc.id} ${data.clinicName || ""}`);
      continue;
    }
    const status = await headStatus(url);
    console.log(`${status} ${data.clinicName || doc.id} ${url}`);
    if (status === 404) broken.push({ id: doc.id, name: data.clinicName || doc.id, url, status });

    if (APPLY) {
      const patch: Record<string, unknown> = {
        profileLinkStatus: status,
        profileLinkBroken: status === 404,
        updatedAt: new Date().toISOString(),
      };
      if (!data.profileUrl && url) {
        patch.profileUrl = url;
      }
      await doc.ref.set(patch, { merge: true });
    }
  }

  console.log("\n404 profile links:");
  if (broken.length === 0) console.log("(none)");
  for (const row of broken) console.log(`- ${row.name} ${row.url}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
