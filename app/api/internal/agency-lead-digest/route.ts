import { NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { Resend } from "resend";
import { resolveAgencyBrand } from "@/lib/agency/resolveAgencyBrand";
import { resolveQuoteNotificationDelivery } from "@/lib/services/agencyQuoteNotificationContent";
import { isKnownTestLead } from "@/lib/agency/testLead";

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

  const agencies = await db.collection("agencies").where("status", "==", "active").get();
  const resend = new Resend(process.env.RESEND_API_KEY || "fallback_key");
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  yesterday.setHours(0, 0, 0, 0);
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  let sent = 0;
  for (const agencyDoc of agencies.docs) {
    const agency = agencyDoc.data() || {};
    if (agency.settings?.dailyDigestEnabled === false) continue;
    const delivery = resolveQuoteNotificationDelivery({
      quoteNotificationSettings: agency.settings?.quoteNotificationSettings || agency.quoteNotificationSettings,
      quoteNotificationEmails: agency.settings?.quoteNotificationEmails,
      notificationEmail: agency.settings?.notificationEmail,
    });
    if (delivery.outcome !== "ready") continue;

    const leadsSnap = await agencyDoc.ref.collection("leads").get();
    const quotesSnap = await agencyDoc.ref.collection("quotes").get();
    const newLeads = leadsSnap.docs.filter((d) => {
      const data = d.data();
      if (isKnownTestLead(data)) return false;
      const created = new Date(data.createdAt || 0).getTime();
      return created >= yesterday.getTime() && created < today.getTime();
    });
    const pendingQuotes = quotesSnap.docs.filter((d) => {
      const status = String(d.data()?.status || "");
      return ["requested", "clinic_reviewing", "offer_received", "sent_to_patient"].includes(status);
    });
    const accepted = quotesSnap.docs.filter((d) => d.data()?.status === "accepted");

    const brand = resolveAgencyBrand(agency);
    const html = `<p>Yeni lead: ${newLeads.length}</p><p>Bekleyen teklif: ${pendingQuotes.length}</p><p>Kabul edilen: ${accepted.length}</p>`;
    await resend.emails.send({
      from: brand.fromHeader,
      to: delivery.recipients,
      ...(delivery.replyTo ? { replyTo: delivery.replyTo } : {}),
      subject: `[FH-DIGEST] Günlük özet – ${agency.name || agencyDoc.id}`,
      html,
      text: `Yeni lead: ${newLeads.length}\nBekleyen teklif: ${pendingQuotes.length}\nKabul edilen: ${accepted.length}`,
    });
    sent++;
  }

  return NextResponse.json({ ok: true, sent });
}
