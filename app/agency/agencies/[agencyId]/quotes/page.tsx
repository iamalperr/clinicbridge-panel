"use client";

import { useAgencyWorkspace } from "@/components/agency/AgencyWorkspaceContext";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { isSuperAdmin } from "@/lib/types";
import { agencyLeadDetailPath } from "@/lib/agency/leadQuoteArchitecture";
import { subscribeToQuotes, updateQuoteStatus } from "@/lib/services/quoteService";
import Badge from "@/components/ui/Badge";
import { UI_COLORS } from "@/components/ui/ui-shared";
import { FileText, Loader2, AlertCircle, Search, ChevronDown, ChevronUp, Building2, ExternalLink } from "lucide-react";
import type { QuoteRequest, QuoteStatus } from "@/lib/types/matching";
import { QUOTE_STATUSES } from "@/lib/types/matching";
import { TREATMENT_CATEGORIES, type TreatmentCategory } from "@/lib/types/agency";
import { formatCategoryLabel } from "@/lib/agency/treatmentTaxonomy";
import { useI18n } from "@/lib/i18n-context";

export default function QuotesPage() {
  const { profile, getToken } = useAuth();
  const { agencyId } = useAgencyWorkspace();
  const { t, language } = useI18n();
  const searchParams = useSearchParams();
  const focusQuoteId = searchParams.get("quoteId");

  const [quotes, setQuotes] = useState<QuoteRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filterStatus, setFilterStatus] = useState("all");
  const [expandedId, setExpandedId] = useState<string | null>(focusQuoteId);

  const catLabel = (cat: string) => formatCategoryLabel(cat, language);
  const quoteStatusLabel = (s: string) => QUOTE_STATUSES[s as QuoteStatus]?.[language === "tr" ? "tr" : "en"] || s;

  useEffect(() => {
    if (!agencyId) { setLoading(false); return; }
    const unsub = subscribeToQuotes(agencyId, (data) => { setQuotes(data); setLoading(false); });
    return () => unsub();
  }, [agencyId]);

  useEffect(() => {
    if (focusQuoteId) setExpandedId(focusQuoteId);
  }, [focusQuoteId]);

  if (!agencyId) {
    return (
      <div style={{ padding: 40, textAlign: "center" }}>
        <AlertCircle size={48} color={UI_COLORS.textMuted} />
        <h2 style={{ marginTop: 16, color: UI_COLORS.textPrimary }}>{t("portal.common.noAgencySelected")}</h2>
        <p style={{ color: UI_COLORS.textMuted, marginTop: 8 }}>
          {isSuperAdmin(profile?.role) ? t("portal.common.selectAgency") : t("portal.common.notLinked")}
        </p>
      </div>
    );
  }

  const filtered = quotes.filter((q) => {
    if (filterStatus !== "all" && q.status !== filterStatus) return false;
    if (search) {
      const s = search.toLowerCase();
      return (q.patientName || "").toLowerCase().includes(s)
        || q.treatmentName.toLowerCase().includes(s)
        || (q.patientEmail || "").toLowerCase().includes(s);
    }
    return true;
  });

  const statusCounts = quotes.reduce((acc, q) => {
    acc[q.status] = (acc[q.status] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  const handleStatusChange = async (quoteId: string, newStatus: QuoteStatus) => {
    if (!agencyId) return;
    try {
      const token = await getToken();
      if (token) {
        const res = await fetch(`/api/agency/${agencyId}/quotes/${quoteId}/status`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ status: newStatus }),
        });
        if (res.ok) return;
      }
      await updateQuoteStatus(agencyId, quoteId, newStatus);
    } catch (err) { console.error("Failed to update quote:", err); }
  };

  const statusBadgeVariant = (s: QuoteStatus): "success" | "warning" | "info" | "danger" | "default" => {
    if (s === "accepted") return "success";
    if (s === "rejected" || s === "expired") return "danger";
    if (s === "offer_received" || s === "sent_to_patient") return "info";
    if (s === "requested" || s === "clinic_reviewing") return "warning";
    return "default";
  };

  return (
    <div style={{ padding: "24px 32px", maxWidth: 1400 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 24 }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 800, color: UI_COLORS.textPrimary, letterSpacing: "-0.02em" }}>{t("portal.quotes.title")}</h1>
          <p style={{ fontSize: 14, color: UI_COLORS.textMuted, marginTop: 4 }}>
            {quotes.length} {t("portal.quotes.countSummary")}
          </p>
        </div>
      </div>

      {/* Status Filter Chips */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 16 }}>
        <button onClick={() => setFilterStatus("all")}
          style={{
            padding: "6px 14px", borderRadius: 8, fontSize: 12, fontWeight: 600, cursor: "pointer",
            border: `1px solid ${filterStatus === "all" ? "#10b981" : UI_COLORS.border}`,
            background: filterStatus === "all" ? "rgba(16, 185, 129, 0.08)" : "transparent",
            color: filterStatus === "all" ? "#10b981" : UI_COLORS.textMuted,
          }}>
          {t("portal.quotes.all")} ({quotes.length})
        </button>
        {Object.entries(QUOTE_STATUSES).map(([key, val]) => (
          <button key={key} onClick={() => setFilterStatus(key)}
            style={{
              padding: "6px 14px", borderRadius: 8, fontSize: 12, fontWeight: 600, cursor: "pointer",
              border: `1px solid ${filterStatus === key ? val.color : UI_COLORS.border}`,
              background: filterStatus === key ? `${val.color}14` : "transparent",
              color: filterStatus === key ? val.color : UI_COLORS.textMuted,
            }}>
            {language === "tr" ? val.tr : val.en} {statusCounts[key] ? `(${statusCounts[key]})` : ""}
          </button>
        ))}
      </div>

      {/* Search */}
      <div style={{ position: "relative", maxWidth: 400, marginBottom: 20 }}>
        <Search size={16} style={{ position: "absolute", left: 12, top: 11, color: UI_COLORS.textMuted }} />
        <input type="text" placeholder={t("portal.quotes.searchPlaceholder")} value={search} onChange={(e) => setSearch(e.target.value)}
          style={{ width: "100%", padding: "10px 12px 10px 36px", borderRadius: 10, border: `1px solid ${UI_COLORS.border}`, fontSize: 13, background: "var(--bg-card)", color: UI_COLORS.textPrimary, outline: "none" }} />
      </div>

      {loading ? (
        <div style={{ height: "40vh", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <Loader2 size={32} style={{ animation: "spin 1s linear infinite" }} color="#10b981" />
          <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
        </div>
      ) : filtered.length === 0 ? (
        <div style={{ padding: 48, textAlign: "center", background: "var(--bg-card)", borderRadius: 14, border: `1px solid ${UI_COLORS.border}` }}>
          <FileText size={48} color={UI_COLORS.textMuted} style={{ opacity: 0.3 }} />
          <h3 style={{ marginTop: 16, fontSize: 16, fontWeight: 700, color: UI_COLORS.textPrimary }}>
            {search || filterStatus !== "all" ? t("portal.quotes.noQuotesFilter") : t("portal.quotes.noQuotes")}
          </h3>
          <p style={{ color: UI_COLORS.textMuted, fontSize: 13, marginTop: 8 }}>
            {t("portal.quotes.noQuotesDesc")}
          </p>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {filtered.map((q) => (
            <div key={q.id} style={{
              background: "var(--bg-card)", borderRadius: 14, border: `1px solid ${UI_COLORS.border}`, overflow: "hidden",
              transition: "box-shadow 0.15s",
            }}>
              {/* Header */}
              <button onClick={() => setExpandedId(expandedId === q.id ? null : q.id)}
                style={{
                  width: "100%", padding: "16px 20px", background: "transparent", border: "none",
                  cursor: "pointer", display: "flex", alignItems: "center", gap: 16, textAlign: "left",
                }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4 }}>
                    <span style={{ fontSize: 14, fontWeight: 700, color: UI_COLORS.textPrimary }}>
                      {q.patientName || t("portal.quotes.anonymousPatient")}
                    </span>
                    <Badge label={quoteStatusLabel(q.status)} variant={statusBadgeVariant(q.status)} />
                  </div>
                  <div style={{ display: "flex", gap: 16, fontSize: 12, color: UI_COLORS.textMuted }}>
                    <span>{q.treatmentName}</span>
                    <span>{catLabel(q.treatmentCategory)}</span>
                    <span>{q.selectedClinicNames?.length || 0} {t("portal.quotes.clinics")}</span>
                    {q.patientCountry && <span>🌍 {q.patientCountry}</span>}
                  </div>
                </div>
                {expandedId === q.id ? <ChevronUp size={16} color={UI_COLORS.textMuted} /> : <ChevronDown size={16} color={UI_COLORS.textMuted} />}
              </button>

              {/* Expanded Detail */}
              {expandedId === q.id && (
                <div style={{ padding: "0 20px 20px", borderTop: `1px solid ${UI_COLORS.border}` }}>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginTop: 16 }}>
                    <div>
                      <p style={{ fontSize: 11, fontWeight: 700, color: UI_COLORS.textMuted, textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 6 }}>{t("portal.quotes.patientInfo")}</p>
                      <div style={{ fontSize: 13, color: UI_COLORS.textSecondary, lineHeight: 1.8 }}>
                        <p><strong>{t("portal.quotes.name")}:</strong> {q.patientName || "—"}</p>
                        <p><strong>{t("portal.quotes.email")}:</strong> {q.patientEmail || "—"}</p>
                        <p><strong>{t("portal.quotes.country")}:</strong> {q.patientCountry || "—"}</p>
                        <p><strong>{t("portal.quotes.consent")}:</strong> {q.consentStatus}</p>
                        {q.leadId && agencyId && (
                          <p style={{ marginTop: 8 }}>
                            <Link
                              href={agencyLeadDetailPath(agencyId, q.leadId)}
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 6,
                                fontSize: 13,
                                fontWeight: 600,
                                color: "#10b981",
                                textDecoration: "none",
                              }}
                            >
                              <ExternalLink size={13} />
                              {t("portal.quotes.viewLead")}
                            </Link>
                          </p>
                        )}
                      </div>
                    </div>
                    <div>
                      <p style={{ fontSize: 11, fontWeight: 700, color: UI_COLORS.textMuted, textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 6 }}>{t("portal.quotes.treatment")}</p>
                      <div style={{ fontSize: 13, color: UI_COLORS.textSecondary, lineHeight: 1.8 }}>
                        <p><strong>{t("portal.quotes.treatment")}:</strong> {q.treatmentName}</p>
                        <p><strong>{t("portal.quotes.category")}:</strong> {catLabel(q.treatmentCategory)}</p>
                        {q.subTreatment && <p><strong>{t("portal.quotes.subTreatment")}:</strong> {q.subTreatment}</p>}
                      </div>
                    </div>
                  </div>

                  {q.selectedClinicNames && q.selectedClinicNames.length > 0 && (
                    <div style={{ marginTop: 16 }}>
                      <p style={{ fontSize: 11, fontWeight: 700, color: UI_COLORS.textMuted, textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 8 }}>{t("portal.quotes.selectedClinics")}</p>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                        {q.selectedClinicNames.map((name, i) => (
                          <span key={i} style={{
                            display: "flex", alignItems: "center", gap: 4,
                            padding: "6px 12px", borderRadius: 8, fontSize: 12, fontWeight: 600,
                            background: "rgba(16, 185, 129, 0.06)", border: `1px solid rgba(16, 185, 129, 0.15)`,
                            color: "#10b981",
                          }}>
                            <Building2 size={12} /> {name}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {q.clinicOffers && q.clinicOffers.length > 0 && (
                    <div style={{ marginTop: 16 }}>
                      <p style={{ fontSize: 11, fontWeight: 700, color: UI_COLORS.textMuted, textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 8 }}>{t("portal.quotes.clinicOffers")}</p>
                      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                        {q.clinicOffers.map((offer, i) => (
                          <div key={i} style={{ padding: "12px 16px", borderRadius: 10, border: `1px solid ${UI_COLORS.border}`, background: "var(--bg-app)" }}>
                            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                              <span style={{ fontSize: 13, fontWeight: 700, color: UI_COLORS.textPrimary }}>{offer.clinicName}</span>
                              <span style={{ fontSize: 14, fontWeight: 700, color: "#10b981" }}>{offer.priceMin}–{offer.priceMax} {offer.currency}</span>
                            </div>
                            {offer.packageDetails && <p style={{ fontSize: 12, color: UI_COLORS.textMuted }}>{offer.packageDetails}</p>}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Status Actions */}
                  <div style={{ marginTop: 16, display: "flex", gap: 8 }}>
                    <select
                      value={q.status}
                      onChange={(e) => handleStatusChange(q.id, e.target.value as QuoteStatus)}
                      style={{
                        padding: "8px 12px", borderRadius: 8, border: `1px solid ${UI_COLORS.border}`,
                        fontSize: 13, background: "var(--bg-card)", color: UI_COLORS.textPrimary, cursor: "pointer",
                      }}
                    >
                      {Object.entries(QUOTE_STATUSES).map(([k, v]) => (
                        <option key={k} value={k}>{language === "tr" ? v.tr : v.en}</option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
