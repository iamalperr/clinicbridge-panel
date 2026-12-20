/**
 * Normalize clinic and lead treatment fields onto the canonical taxonomy.
 *
 *   npx tsx scripts/migrate-treatment-taxonomy.ts            # dry-run (default)
 *   npx tsx scripts/migrate-treatment-taxonomy.ts --apply    # write
 *
 * Dry-run prints planned changes and writes nothing.
 * Existing valid categories are preserved; messy codes are mapped.
 * Facility-type codes move to facilityType and leave the category list.
 */

import { getAdminDb } from "../lib/firebase-admin";
import { mapTreatmentText, normalizeClinicTaxonomy } from "../lib/agency/treatmentTaxonomy";

const APPLY = process.argv.includes("--apply");

async function main() {
  const db = getAdminDb();
  if (!db) {
    console.error("Firestore admin is unavailable.");
    process.exit(1);
  }

  const agencies = await db.collection("agencies").get();
  let clinicChanges = 0;
  let leadChanges = 0;

  for (const agency of agencies.docs) {
    const clinics = await agency.ref.collection("clinics").get();
    for (const clinic of clinics.docs) {
      const data = clinic.data() || {};
      const next = normalizeClinicTaxonomy(data);
      const prevCats = JSON.stringify(data.treatmentCategories || []);
      const nextCats = JSON.stringify(next.treatmentCategories);
      const prevSubs = JSON.stringify(data.subTreatments || []);
      const nextSubs = JSON.stringify(next.subTreatments);
      const changed =
        prevCats !== nextCats ||
        JSON.stringify(data.categories || []) !== nextCats ||
        prevSubs !== nextSubs ||
        (data.facilityType || null) !== next.facilityType;
      if (!changed) continue;
      clinicChanges += 1;
      console.log(
        JSON.stringify({
          kind: "clinic",
          agencyId: agency.id,
          clinicId: clinic.id,
          name: data.clinicName || data.name || "",
          from: data.treatmentCategories || [],
          to: next.treatmentCategories,
          subTreatments: next.subTreatments,
          facilityType: next.facilityType,
        })
      );
      if (APPLY) {
        await clinic.ref.set(
          {
            categories: next.categories,
            treatmentCategories: next.treatmentCategories,
            subTreatments: next.subTreatments,
            facilityType: next.facilityType,
          },
          { merge: true }
        );
      }
    }

    const leads = await agency.ref.collection("leads").get();
    for (const lead of leads.docs) {
      const data = lead.data() || {};
      const mapped = mapTreatmentText(String(data.treatmentCategory || data.treatmentSubcategory || ""));
      const sub = mapTreatmentText(String(data.treatmentSubcategory || data.treatmentCategory || ""));
      const category = mapped.category || "other";
      const subTreatment = sub.subTreatment || mapped.subTreatment || null;
      if (data.treatmentCategory === category && (data.subTreatment || null) === subTreatment) continue;
      leadChanges += 1;
      console.log(
        JSON.stringify({
          kind: "lead",
          agencyId: agency.id,
          leadId: lead.id,
          from: data.treatmentCategory || null,
          to: category,
          subTreatment,
        })
      );
      if (APPLY) {
        await lead.ref.set(
          {
            treatmentCategory: category,
            subTreatment,
            treatmentSubcategory: subTreatment || data.treatmentSubcategory || null,
          },
          { merge: true }
        );
      }
    }
  }

  console.log(JSON.stringify({ apply: APPLY, clinicChanges, leadChanges }));
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : "migration failed");
  process.exit(1);
});
