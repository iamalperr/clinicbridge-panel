import { NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { scheduleAndProcessAgencyLeadNotification } from "@/lib/services/agencyNotificationService";

export const dynamic = "force-dynamic";

function authorize(req: Request): boolean {
  const secret = process.env.CRON_SECRET || process.env.INTERNAL_API_SECRET;
  const auth = req.headers.get("authorization") || "";
  const headerSecret = req.headers.get("x-cron-secret") || "";
  const bearer = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  return Boolean(secret && (bearer === secret || headerSecret === secret));
}

export async function GET(req: Request) {
  return POST(req);
}

export async function POST(req: Request) {
  if (!authorize(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const db = getAdminDb();
  if (!db) return NextResponse.json({ error: "unavailable" }, { status: 503 });

  const cutoff = Date.now() - 48 * 60 * 60 * 1000;
  const agencies = await db.collection("agencies").where("status", "==", "active").get();
  let reminded = 0;
  for (const agencyDoc of agencies.docs) {
    const quotes = await agencyDoc.ref.collection("quotes").get();
    for (const quote of quotes.docs) {
      const data = quote.data() || {};
      const status = String(data.status || "");
      if (!["requested", "clinic_reviewing"].includes(status)) continue;
      if (data.reminder48hSentAt) continue;
      const created = new Date(data.createdAt || 0).getTime();
      if (!created || created > cutoff) continue;
      const leadId = String(data.leadId || "");
      if (!leadId) continue;
      await scheduleAndProcessAgencyLeadNotification(agencyDoc.id, leadId, { quoteId: quote.id });
      await quote.ref.set({ reminder48hSentAt: new Date().toISOString() }, { merge: true });
      reminded++;
    }
  }
  return NextResponse.json({ ok: true, reminded });
}
