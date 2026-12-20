"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  collection,
  onSnapshot,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/lib/auth-context";
import SectionCard from "@/components/ui/SectionCard";
import { Button } from "@/components/ui/Button";
import { UI_COLORS } from "@/components/ui/ui-shared";
import {
  AlertCircle,
  ArrowDownUp,
  CheckCircle2,
  Loader2,
  RotateCcw,
  Save,
} from "lucide-react";
import type { AgencyClinic } from "@/lib/types/agency";
import type { AgencyMatchingRuleDoc } from "@/lib/types/matching";
import {
  FEELINHEALTHY_NEVER_RECOMMEND_CLINIC_IDS,
  buildFeelinHealthyMigrationRules,
  buildMatchingRuleId,
} from "@/lib/agency/agencyMatchingRules";
import { DEFAULT_AGENCY_CLINIC_LIMIT } from "@/lib/agency/agencyClinicLimit";
import { clinicEligibleForRule } from "@/lib/agency/clinicLocationMatch";
import { formatCategoryLabel } from "@/lib/agency/treatmentTaxonomy";

const BRANCH_LABELS: Record<string, { tr: string; en: string }> = {
  dental: { tr: "Diş Tedavisi", en: "Dental" },
  ivf: { tr: "Tüp Bebek (IVF)", en: "IVF" },
  cardiology: { tr: "Kardiyoloji", en: "Cardiology" },
  check_up: { tr: "Check-Up", en: "Check-Up" },
  eye_treatments: { tr: "Göz Tedavisi", en: "Eye Treatments" },
  hair_transplant: { tr: "Saç Ekimi", en: "Hair Transplant" },
  aesthetic_surgery: { tr: "Estetik & Plastik Cerrahi", en: "Aesthetic Surgery" },
};

const SIDE_LABELS: Record<string, { tr: string; en: string }> = {
  anatolian: { tr: "Anadolu Yakası", en: "Anatolian Side" },
  european: { tr: "Avrupa Yakası", en: "European Side" },
  any: { tr: "—", en: "—" },
};

function clinicLabel(c: AgencyClinic): string {
  return String(
    (c as any).clinicName ||
      (c as any).displayNameTr ||
      (c as any).name ||
      c.id
  );
}

interface Props {
  agencyId: string;
  clinics: AgencyClinic[];
  language: string;
  t: (key: string) => string;
}

export default function AgencyRecommendationRulesPanel({
  agencyId,
  clinics,
  language,
  t,
}: Props) {
  const { getToken } = useAuth();
  const isTr = language === "tr";
  const [rules, setRules] = useState<AgencyMatchingRuleDoc[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string[]>>({});
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const activeClinics = useMemo(
    () =>
      clinics.filter((c): c is AgencyClinic & { id: string } => {
        if (!c.id) return false;
        const status = String((c as any).status || "active").toLowerCase();
        if (status !== "active") return false;
        if (FEELINHEALTHY_NEVER_RECOMMEND_CLINIC_IDS.has(c.id)) return false;
        return true;
      }),
    [clinics]
  );

  useEffect(() => {
    if (!agencyId) {
      setLoading(false);
      return;
    }
    const q = collection(db, "agencies", agencyId, "matchingRules");
    const unsub = onSnapshot(
      q,
      (snap) => {
        const next = snap.docs.map((d) => {
          const data = d.data() as Omit<AgencyMatchingRuleDoc, "id">;
          return { id: d.id, ...data, agencyId } as AgencyMatchingRuleDoc;
        });
        setRules(next);
        const d: Record<string, string[]> = {};
        for (const r of next) {
          d[r.id] = [...(r.clinicIds || [])].slice(0, DEFAULT_AGENCY_CLINIC_LIMIT);
        }
        setDrafts(d);
        setLoading(false);
      },
      (err) => {
        console.error("[matchingRules subscribe]", err);
        setError(isTr ? "Kurallar yüklenemedi." : "Failed to load rules.");
        setLoading(false);
      }
    );
    return () => unsub();
  }, [agencyId, isTr]);

  const labelBranch = (b: string) => formatCategoryLabel(b, isTr ? "tr" : "en");
  const labelSide = (s: string) =>
    (SIDE_LABELS[s] || { tr: s, en: s })[isTr ? "tr" : "en"];
  const labelCity = (c: string) =>
    c === "istanbul"
      ? isTr
        ? "İstanbul"
        : "Istanbul"
      : c.charAt(0).toUpperCase() + c.slice(1);

  const clinicName = useCallback(
    (id: string) => {
      const found = clinics.find((c) => c.id === id);
      return found ? clinicLabel(found) : id;
    },
    [clinics]
  );

  const setSlot = (ruleId: string, slot: number, clinicId: string) => {
    setDrafts((prev) => {
      const current = [...(prev[ruleId] || [])];
      while (current.length < DEFAULT_AGENCY_CLINIC_LIMIT) current.push("");
      current[slot] = clinicId;
      for (let i = 0; i < current.length; i++) {
        if (i !== slot && current[i] === clinicId) current[i] = "";
      }
      return { ...prev, [ruleId]: current };
    });
  };

  const swapSlots = (ruleId: string) => {
    setDrafts((prev) => {
      const current = [...(prev[ruleId] || [])];
      if (current.length < 2) return prev;
      const next = [...current];
      const first = next[0] || "";
      next[0] = next[1] || "";
      next[1] = first;
      return { ...prev, [ruleId]: next };
    });
  };

  const saveRule = async (rule: AgencyMatchingRuleDoc) => {
    setSavingId(rule.id);
    setError(null);
    try {
      const token = await getToken();
      if (!token) {
        setError(isTr ? "Oturum bulunamadı." : "Authentication required.");
        return;
      }
      const clinicIds = (drafts[rule.id] || [])
        .map((id) => String(id || "").trim())
        .filter(Boolean)
        .slice(0, DEFAULT_AGENCY_CLINIC_LIMIT);

      const res = await fetch(`/api/agency/${agencyId}/matching-rules`, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          ruleId: rule.id,
          treatmentBranch: rule.treatmentBranch,
          city: rule.city,
          side: rule.side,
          clinicIds,
          enabled: rule.enabled !== false,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setError(
          data.message ||
            data.error ||
            (isTr ? "Kayıt başarısız." : "Save failed.")
        );
        return;
      }
      setSavedId(rule.id);
      setTimeout(() => setSavedId(null), 2500);
    } catch (e) {
      console.error(e);
      setError(isTr ? "Kayıt başarısız." : "Save failed.");
    } finally {
      setSavingId(null);
    }
  };

  const resetRuleToLegacy = async (rule: AgencyMatchingRuleDoc) => {
    const legacy = buildFeelinHealthyMigrationRules(agencyId).find(
      (r) =>
        r.treatmentBranch === rule.treatmentBranch &&
        r.city === rule.city &&
        r.side === rule.side
    );
    if (!legacy) return;
    setDrafts((prev) => ({
      ...prev,
      [rule.id]: [...legacy.clinicIds].slice(0, DEFAULT_AGENCY_CLINIC_LIMIT),
    }));
  };

  const sortedRules = useMemo(() => {
    return [...rules].sort((a, b) => {
      const ba = `${a.treatmentBranch}|${a.city}|${a.side}`;
      const bb = `${b.treatmentBranch}|${b.city}|${b.side}`;
      return ba.localeCompare(bb);
    });
  }, [rules]);

  if (loading) {
    return (
      <SectionCard title={t("portal.matching.recommendationRules")}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, color: UI_COLORS.textMuted }}>
          <Loader2 size={16} style={{ animation: "spin 1s linear infinite" }} />
          {isTr ? "Yükleniyor…" : "Loading…"}
        </div>
      </SectionCard>
    );
  }

  return (
    <SectionCard title={t("portal.matching.recommendationRules")}>
      <p style={{ fontSize: 13, color: UI_COLORS.textMuted, marginBottom: 16 }}>
        {t("portal.matching.recommendationRulesDesc")}
      </p>
      <p style={{ fontSize: 12, color: UI_COLORS.textSecondary, marginBottom: 16 }}>
        {isTr
          ? `Hasta görünümü en fazla ${DEFAULT_AGENCY_CLINIC_LIMIT} klinik (acenta varsayılanı). Boş kural otomatik eşleşir.`
          : `Patient-facing max is ${DEFAULT_AGENCY_CLINIC_LIMIT} clinics (agency default). Empty rules auto-match.`}
      </p>

      {error && (
        <div
          style={{
            display: "flex",
            gap: 8,
            alignItems: "center",
            marginBottom: 12,
            color: "#b91c1c",
            fontSize: 13,
          }}
        >
          <AlertCircle size={16} />
          {error}
        </div>
      )}

      {sortedRules.length === 0 ? (
        <p style={{ fontSize: 13, color: UI_COLORS.textMuted, fontStyle: "italic" }}>
          {t("portal.matching.noRecommendationRules")}
        </p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {sortedRules.map((rule) => {
            const draft = drafts[rule.id] || [];
            const slots = Array.from({ length: DEFAULT_AGENCY_CLINIC_LIMIT }, (_, i) => draft[i] || "");
            const eligibleClinics = activeClinics.filter((c) =>
              clinicEligibleForRule(c, {
                treatmentBranch: rule.treatmentBranch,
                city: rule.city,
                side: rule.side,
              })
            );
            const optionsFor = (slotIndex: number) =>
              eligibleClinics.filter((c) => !slots.some((id, i) => i !== slotIndex && id === c.id));

            return (
              <div
                key={rule.id}
                style={{
                  padding: "14px 16px",
                  borderRadius: 10,
                  border: `1px solid ${UI_COLORS.border}`,
                  background: "var(--bg-app)",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: 12,
                    flexWrap: "wrap",
                    marginBottom: 12,
                  }}
                >
                  <div>
                    <p
                      style={{
                        fontSize: 14,
                        fontWeight: 700,
                        color: UI_COLORS.textPrimary,
                      }}
                    >
                      {labelBranch(rule.treatmentBranch)}
                    </p>
                    <p style={{ fontSize: 12.5, color: UI_COLORS.textMuted, marginTop: 2 }}>
                      {labelCity(rule.city)}
                      {rule.side !== "any" ? ` · ${labelSide(rule.side)}` : ""}
                    </p>
                  </div>
                  <span
                    style={{
                      fontSize: 11,
                      fontWeight: 600,
                      color: rule.enabled !== false ? "#059669" : UI_COLORS.textMuted,
                      alignSelf: "flex-start",
                    }}
                  >
                    {rule.enabled !== false
                      ? isTr
                        ? "Aktif"
                        : "Enabled"
                      : isTr
                        ? "Kapalı"
                        : "Disabled"}
                  </span>
                </div>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr 1fr auto",
                    gap: 10,
                    alignItems: "end",
                  }}
                >
                  {slots.map((slotValue, slotIndex) => (
                    <label key={slotIndex} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                      <span style={{ fontSize: 11.5, fontWeight: 600, color: UI_COLORS.textMuted }}>
                        {isTr ? `Klinik ${slotIndex + 1}` : `Clinic ${slotIndex + 1}`}
                      </span>
                      <select
                        value={slotValue}
                        onChange={(e) => setSlot(rule.id, slotIndex, e.target.value)}
                        style={{
                          padding: "8px 10px",
                          borderRadius: 8,
                          border: `1px solid ${UI_COLORS.border}`,
                          fontSize: 13,
                          background: "var(--bg-app)",
                          color: UI_COLORS.textPrimary,
                        }}
                      >
                        <option value="">
                          {slotIndex === 0
                            ? isTr
                              ? "— Seçin —"
                              : "— Select —"
                            : isTr
                              ? "— (isteğe bağlı) —"
                              : "— (optional) —"}
                        </option>
                        {optionsFor(slotIndex).map((c) => (
                          <option key={c.id} value={c.id}>
                            {clinicLabel(c)}
                          </option>
                        ))}
                        {slotValue && !eligibleClinics.some((c) => c.id === slotValue) && (
                          <option value={slotValue}>{clinicName(slotValue)} (stale)</option>
                        )}
                      </select>
                    </label>
                  ))}

                  <button
                    type="button"
                    onClick={() => swapSlots(rule.id)}
                    title={isTr ? "Sırayı değiştir" : "Swap order"}
                    style={{
                      height: 38,
                      width: 38,
                      borderRadius: 8,
                      border: `1px solid ${UI_COLORS.border}`,
                      background: "transparent",
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      color: UI_COLORS.textSecondary,
                    }}
                  >
                    <ArrowDownUp size={16} />
                  </button>
                </div>

                <div
                  style={{
                    display: "flex",
                    gap: 8,
                    marginTop: 12,
                    justifyContent: "flex-end",
                    flexWrap: "wrap",
                  }}
                >
                  {agencyId === "feelinhealthy" ||
                  buildMatchingRuleId(rule.treatmentBranch, rule.city, rule.side) ===
                    rule.id ? (
                    <Button
                      variant="secondary"
                      onClick={() => resetRuleToLegacy(rule)}
                      type="button"
                    >
                      <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <RotateCcw size={14} />
                        {t("portal.matching.resetToDefault")}
                      </span>
                    </Button>
                  ) : null}
                  <Button
                    onClick={() => saveRule(rule)}
                    isLoading={savingId === rule.id}
                    type="button"
                  >
                    <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      {savedId === rule.id ? (
                        <CheckCircle2 size={16} />
                      ) : (
                        <Save size={16} />
                      )}
                      {savedId === rule.id
                        ? t("portal.matching.saved")
                        : t("portal.matching.saveRule")}
                    </span>
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </SectionCard>
  );
}
