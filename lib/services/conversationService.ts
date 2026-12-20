import { db } from "@/lib/firebase";
import { 
  collection, 
  doc, 
  setDoc, 
  getDoc, 
  getDocs, 
  query, 
  where, 
  orderBy, 
  limit, 
  onSnapshot,
  updateDoc,
  serverTimestamp
} from "firebase/firestore";
import type { Conversation, ConversationStatus } from "@/lib/types/conversation";

/**
 * Client-side subscription for Recent Conversations
 */
export function subscribeToRecentConversations(
  agencyId: string,
  limitCount: number = 5,
  callback: (data: Conversation[]) => void
) {
  const q = query(
    collection(db, "agencies", agencyId, "conversations"),
    orderBy("lastActivityAt", "desc"),
    limit(limitCount)
  );
  
  return onSnapshot(q, (snap) => {
    const results = snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Conversation));
    callback(results);
  });
}

/**
 * Calculate funnel & health metrics directly from the raw conversations data.
 * In a huge production DB, this might be a Cloud Function aggregation,
 * but this approach works efficiently for moderate limits.
 */
export async function getConversationStats(agencyId: string) {
  // To keep it lightweight and fast, we can query the latest N conversations (e.g. 500)
  // or use count queries if we need absolute totals. 
  // We'll use a direct fetch for the last 30 days of data in a robust setup.
  
  const q = query(
    collection(db, "agencies", agencyId, "conversations"),
    orderBy("createdAt", "desc"),
    limit(500)
  );
  
  const snap = await getDocs(q);
  const convos = snap.docs.map(d => d.data() as Conversation);

  const leadsSnap = await getDocs(collection(db, "agencies", agencyId, "leads"));
  const testLeadIds = new Set(
    leadsSnap.docs
      .filter((d) => d.data()?.isTest === true)
      .map((d) => d.id)
  );
  const quotesSnap = await getDocs(collection(db, "agencies", agencyId, "quotes"));
  const quoteRequests = quotesSnap.docs.filter((d) => {
    const data = d.data() || {};
    if (data.isTest === true) return false;
    if (data.leadId && testLeadIds.has(String(data.leadId))) return false;
    return true;
  }).length;

  let appointmentCount = 0;
  try {
    const apptSnap = await getDocs(collection(db, "agencies", agencyId, "appointments"));
    appointmentCount = apptSnap.docs.filter((d) => d.data()?.isTest !== true).length;
  } catch {
    appointmentCount = 0;
  }
  
  const totalConversations = convos.length;
  let todaysConversations = 0;
  let clinicRecommended = 0;
  let appointments = appointmentCount;
  let totalCompletionScore = 0;
  
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

  convos.forEach(c => {
    // Check if created today
    const createdDate = c.createdAt?.toDate ? c.createdAt.toDate() : new Date(c.createdAt);
    if (createdDate >= todayStart) {
      todaysConversations++;
    }

    if (c.status === "clinic_recommended" || c.status === "quote_requested" || c.status === "appointment_scheduled") {
      clinicRecommended++;
    }
    if (appointmentCount === 0 && (c.status === "appointment_scheduled" || c.appointmentId)) {
      appointments++;
    }
    
    totalCompletionScore += (c.aiCompletionRate || 0);
  });

  const avgCompletionRate = totalConversations > 0 ? Math.round(totalCompletionScore / totalConversations) : 0;
  
  return {
    totalConversations,
    todaysConversations,
    clinicRecommended,
    quoteRequests,
    appointments,
    avgCompletionRate,
    qualified: Math.round(totalConversations * 0.7) // Example fallback/mock logic if 'qualified' state isn't strictly tracked yet
  };
}

/**
 * Server-side / Admin equivalent for upserting a conversation (Called from matching-chat API)
 */
// This logic is mostly moved to matching-chat/route.ts via adminDb directly 
// to avoid importing client firebase SDKs in the server route.
