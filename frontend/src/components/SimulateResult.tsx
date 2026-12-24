import { useEffect, useState } from "react";
import {
  SimulationResult,
  FrontendCardsPayload,
  AffectedGroupItem,
} from "@/lib/api";
import {
  TrendingUp,
  TrendingDown,
  FileText,
  Users,
  BarChart3,
  Milestone,
  Globe,
  ShieldAlert,
  Sparkles,
  Building2,
  CalendarClock,
  UsersRound,
  ArrowUpRight,
  ArrowDownRight,
  Loader2,
} from "lucide-react";

interface Props {
  results: SimulationResult | null;
  loading?: boolean;
  readySections?: string[];
  streaming?: boolean;
}

const DEFAULT_CARDS: FrontendCardsPayload = {
  policy_summary: {
    simple_meaning: "Not estimated yet.",
    issuing_ministry: "Not estimated",
    implementation_timeline: "Not estimated",
    total_people_impacted_india: "Not estimated",
    confidence_score: 0,
  },
  affected_groups: {
    groups: [],
    confidence_score: 0,
  },
  economic_impact: {
    gdp_impact_percent: "Not estimated",
    revenue_generated_inr_crores: "Not estimated",
    required_public_spend_inr: "Not estimated",
    tax_collection_impact: "Not estimated",
    employment_impact_jobs: "Not estimated",
    inflation_risk: "Unknown",
    fiscal_deficit_impact: "Not estimated",
    confidence_score: 0,
  },
  timeline: {
    year_1: { immediate_effect: "Not estimated", adoption_or_growth: "Not estimated", inr_crore_estimate: "Not estimated" },
    year_2_3: { immediate_effect: "Not estimated", adoption_or_growth: "Not estimated", inr_crore_estimate: "Not estimated" },
    year_5: { immediate_effect: "Not estimated", adoption_or_growth: "Not estimated", inr_crore_estimate: "Not estimated" },
    year_10: { immediate_effect: "Not estimated", adoption_or_growth: "Not estimated", inr_crore_estimate: "Not estimated" },
    confidence_score: 0,
  },
  global_impact: {
    india_global_position: "Not estimated",
    fdi_impact: "Not estimated",
    trade_balance_impact: "Not estimated",
    comparison_usa_china_eu: "Not estimated",
    world_bank_imf_reaction: "Not estimated",
    competitiveness_score_change: "Not estimated",
    confidence_score: 0,
  },
  protest_risk: {
    risk_score_1_to_10: 1,
    likely_protesting_groups: [],
    high_risk_states_cities: [],
    historical_similar_protests: [],
    confidence_score: 0,
  },
  improvements: {
    three_bold_improvements: [],
    lower_protest_risk_modified_version: "Not estimated",
    phased_rollout_recommendation: "Not estimated",
    confidence_score: 0,
  },
};

function ConfidenceMeter({ score }: { score?: number }) {
  const safe = Math.max(0, Math.min(100, typeof score === "number" ? Math.round(score) : 0));
  const tone =
    safe >= 75 ? "bg-success" : safe >= 50 ? "bg-accent" : "bg-warning";

  return (
    <div
      className="flex items-center gap-2 shrink-0"
      title={`Model confidence: ${safe}%`}
    >
      <div className="hidden sm:block h-1 w-10 overflow-hidden rounded-full bg-secondary">
        <div className={`h-full rounded-full ${tone}`} style={{ width: `${safe}%` }} />
      </div>
      <span className="metric-value text-[11px] font-medium text-muted-foreground">
        {safe}%
      </span>
    </div>
  );
}

function parsePercent(value?: string): number {
  if (!value) return 0;
  const n = Number(String(value).replace(/[^0-9.+-]/g, ""));
  return Number.isFinite(n) ? n : 0;
}

function riskMeta(score: number): { label: string; textClass: string; badgeClass: string; barClass: string } {
  if (score > 7) {
    return {
      label: "High risk",
      textClass: "text-destructive",
      badgeClass: "status-badge-negative",
      barClass: "bg-destructive",
    };
  }
  if (score >= 4) {
    return {
      label: "Moderate risk",
      textClass: "text-warning",
      badgeClass: "status-badge-warning",
      barClass: "bg-warning",
    };
  }
  return {
    label: "Low risk",
    textClass: "text-success",
    badgeClass: "status-badge-positive",
    barClass: "bg-success",
  };
}

function inflationLevel(value?: string): 1 | 2 | 3 {
  const v = (value || "").toLowerCase();
  if (v.includes("high")) return 3;
  if (v.includes("medium") || v.includes("mod")) return 2;
  return 1;
}

function parseFinancialImpact(estimate: string | undefined): {
  type: "PROFIT" | "COST" | "LOSS" | "NEUTRAL";
  amount: string;
} {
  const text = (estimate || "").toUpperCase();
  const cleanAmount = text
    .replace(/\b(PROFIT|GENERATE|GAIN)\b/i, "")
    .replace(/\b(COST|SPEND|LOSS)\b/i, "")
    .replace(/\s+/g, " ")
    .trim();

  if (text.includes("PROFIT") || text.includes("GENERATE") || text.includes("GAIN")) {
    return { type: "PROFIT", amount: cleanAmount };
  }
  if (text.includes("LOSS")) return { type: "LOSS", amount: cleanAmount };
  if (text.includes("COST") || text.includes("SPEND")) return { type: "COST", amount: cleanAmount };
  return { type: "NEUTRAL", amount: estimate || "N/A" };
}

function ShimmerBar({ className = "" }: { className?: string }) {
  return <div className={`card-shimmer rounded ${className}`} aria-hidden="true" />;
}

function LoadingReportCard({
  icon: Icon,
  title,
  subtitle,
  variant = "rows",
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  subtitle?: string;
  variant?: "summary" | "kpis" | "rows" | "timeline" | "grid" | "options";
}) {
  return (
    <article
      className="card-elevated flex flex-col overflow-hidden"
      aria-busy="true"
      aria-label={`${title} loading`}
    >
      <header className="flex items-start justify-between gap-4 px-6 pt-5 pb-4">
        <div className="flex items-start gap-3 min-w-0">
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-secondary text-muted-foreground">
            <Icon className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h3 className="text-[15px] font-semibold tracking-tight text-foreground leading-snug">
              {title}
            </h3>
            {subtitle && (
              <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>
            )}
          </div>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-accent/30 bg-info-subtle px-2.5 py-0.5 text-[11px] font-medium text-accent">
          <Loader2 className="h-3 w-3 animate-spin" />
          Loading...
        </span>
      </header>

      <div className="flex-1 px-6 pb-6 border-t border-border/70 pt-4">
        {variant === "summary" && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.5fr_1fr]">
            <div className="space-y-2.5">
              <ShimmerBar className="h-4 w-full" />
              <ShimmerBar className="h-4 w-11/12" />
              <ShimmerBar className="h-4 w-3/4" />
            </div>
            <div className="space-y-3 border-t border-border/70 pt-4 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6">
              <ShimmerBar className="h-7 w-4/5" />
              <ShimmerBar className="h-7 w-3/4" />
              <ShimmerBar className="h-7 w-2/3" />
            </div>
          </div>
        )}

        {variant === "kpis" && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <ShimmerBar className="h-14 w-full rounded-lg" />
              <ShimmerBar className="h-14 w-full rounded-lg" />
            </div>
            <div className="space-y-2.5">
              <ShimmerBar className="h-3.5 w-full" />
              <ShimmerBar className="h-3.5 w-5/6" />
              <ShimmerBar className="h-3.5 w-4/5" />
              <ShimmerBar className="h-3.5 w-3/4" />
            </div>
          </div>
        )}

        {variant === "timeline" && (
          <div className="space-y-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="flex items-start gap-3">
                <ShimmerBar className="h-3 w-3 mt-1 rounded-full shrink-0" />
                <div className="flex-1 space-y-1.5">
                  <div className="flex justify-between gap-4">
                    <ShimmerBar className="h-3.5 w-16" />
                    <ShimmerBar className="h-3.5 w-24" />
                  </div>
                  <ShimmerBar className="h-3 w-11/12" />
                </div>
              </div>
            ))}
          </div>
        )}

        {variant === "grid" && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="space-y-2">
                <ShimmerBar className="h-3 w-20" />
                <ShimmerBar className="h-4 w-full" />
                <ShimmerBar className="h-3.5 w-4/5" />
              </div>
            ))}
          </div>
        )}

        {variant === "options" && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="space-y-2 border-l-2 border-border pl-4">
                  <ShimmerBar className="h-3 w-16" />
                  <ShimmerBar className="h-3.5 w-full" />
                  <ShimmerBar className="h-3.5 w-4/5" />
                </div>
              ))}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 border-t border-border/70 pt-4">
              <ShimmerBar className="h-10 w-full" />
              <ShimmerBar className="h-10 w-full" />
            </div>
          </div>
        )}

        {variant === "rows" && (
          <div className="space-y-3.5">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="space-y-1.5">
                <div className="flex justify-between gap-4">
                  <ShimmerBar className="h-4 w-1/3" />
                  <ShimmerBar className="h-4 w-20 rounded-full" />
                </div>
                <ShimmerBar className="h-3 w-5/6" />
              </div>
            ))}
          </div>
        )}
      </div>
    </article>
  );
}

function loadingSkeleton() {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
      <div className="lg:col-span-2">
        <LoadingReportCard icon={FileText} title="Policy Summary" subtitle="Executive overview and scope" variant="summary" />
      </div>
      <LoadingReportCard icon={BarChart3} title="Economic Impact" subtitle="Macroeconomic & fiscal outlook" variant="kpis" />
      <LoadingReportCard icon={Users} title="Affected Groups" subtitle="Cohorts winning or bearing cost" variant="rows" />
      <LoadingReportCard icon={Milestone} title="Horizon & Fiscal Estimate" subtitle="Projected rollout phases" variant="timeline" />
      <LoadingReportCard icon={ShieldAlert} title="Protest Risk" subtitle="Social friction & precedent scan" variant="kpis" />
    </div>
  );
}

function cleanText(value: string | undefined, fallback = "Not estimated"): string {
  const text = (value || "").replace(/\s+/g, " ").trim();
  if (!text) return fallback;
  return text;
}

function polishSummary(text: string | undefined, _policyText: string | undefined): string {
  const raw = (text || "").trim();
  if (!raw) return "Summary not available yet.";
  const cleaned = raw.replace(/\s+/g, " ").trim();
  return /[.!?]$/.test(cleaned) ? cleaned : `${cleaned}.`;
}

function normalizeStatus(status: string | undefined, reason: string | undefined): "BENEFITED" | "OPPRESSED" {
  const s = (status || "").toUpperCase();
  const r = (reason || "").toLowerCase();
  if (s.includes("BENEFIT") && !s.includes("NEGAT")) return "BENEFITED";
  if (s.includes("OPPRESS") || s.includes("HARM") || s.includes("SUFFER") || s.includes("NEGAT")) return "OPPRESSED";
  if (/(gain|benefit|support|improv|access|lower tax|relief)/.test(r)) return "BENEFITED";
  return "OPPRESSED";
}

function normalizeAffectedGroups(existing: AffectedGroupItem[]): AffectedGroupItem[] {
  return (existing || [])
    .map((g) => ({
      group_name: cleanText(g.group_name, ""),
      population_impact_percent: cleanText(g.population_impact_percent, ""),
      estimated_population_count: cleanText(g.estimated_population_count, ""),
      status: normalizeStatus(g.status, g.reason),
      reason: cleanText(g.reason, ""),
    }))
    .filter((g) => g.group_name.length > 0)
    .slice(0, 8);
}

function toStringArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((item) => typeof item === "string" && item.trim().length > 0);
  }
  if (typeof value === "string" && value.trim().length > 0) {
    return value
      .split(/[,|]/)
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}

function ReportCard({
  icon: Icon,
  title,
  subtitle,
  score,
  className = "",
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  subtitle?: string;
  score?: number;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <article className={`card-elevated flex flex-col overflow-hidden ${className}`}>
      <header className="flex items-start justify-between gap-4 px-6 pt-5 pb-4">
        <div className="flex items-start gap-3 min-w-0">
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-secondary text-foreground/80">
            <Icon className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h3 className="text-[15px] font-semibold tracking-tight text-foreground leading-snug">
              {title}
            </h3>
            {subtitle && (
              <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>
            )}
          </div>
        </div>
        <ConfidenceMeter score={score} />
      </header>
      <div className="flex-1 px-6 pb-6">{children}</div>
    </article>
  );
}

export default function SimulateResult({
  results,
  loading = false,
  readySections,
  streaming = false,
}: Props) {
  const [visibleSections, setVisibleSections] = useState(0);

  useEffect(() => {
    // When caller controls progressive visibility via readySections, skip timers.
    if (readySections) return;

    if (loading || !results) {
      setVisibleSections(0);
      return;
    }

    setVisibleSections(0);
    const totalSections = 7;
    const timers: ReturnType<typeof setTimeout>[] = [];

    for (let index = 1; index <= totalSections; index += 1) {
      timers.push(
        setTimeout(() => {
          setVisibleSections(index);
        }, index * 60)
      );
    }

    return () => {
      timers.forEach((timer) => clearTimeout(timer));
    };
  }, [loading, results, readySections]);

  if (loading && (!readySections || readySections.length === 0)) {
    return loadingSkeleton();
  }

  const isSectionVisible = (id: string, fallbackIndex: number): boolean => {
    if (readySections) {
      return readySections.includes(id);
    }
    return visibleSections >= fallbackIndex;
  };

  const payload = results?.frontend_cards || {
    policy_summary: results?.policy_summary,
    affected_groups: results?.affected_groups_section,
    economic_impact: results?.economic_impact_section,
    timeline: results?.timeline,
    global_impact: results?.global_impact,
    protest_risk: results?.protest_risk_section,
    improvements: results?.improvements,
  };

  const cards: FrontendCardsPayload = {
    ...DEFAULT_CARDS,
    ...payload,
    policy_summary: { ...DEFAULT_CARDS.policy_summary, ...payload?.policy_summary },
    affected_groups: { ...DEFAULT_CARDS.affected_groups, ...payload?.affected_groups },
    economic_impact: { ...DEFAULT_CARDS.economic_impact, ...payload?.economic_impact },
    timeline: { ...DEFAULT_CARDS.timeline, ...payload?.timeline },
    global_impact: { ...DEFAULT_CARDS.global_impact, ...payload?.global_impact },
    protest_risk: { ...DEFAULT_CARDS.protest_risk, ...payload?.protest_risk },
    improvements: { ...DEFAULT_CARDS.improvements, ...payload?.improvements },
  };

  const gdpNum = parsePercent(cards.economic_impact?.gdp_impact_percent);
  const protestScore = Math.max(1, Math.min(10, Math.round(Number(cards.protest_risk?.risk_score_1_to_10 || 5))));
  const risk = riskMeta(protestScore);
  const summaryText = polishSummary(cards.policy_summary?.simple_meaning, results?.policy_text);
  const totalPeopleImpacted = cleanText(cards.policy_summary?.total_people_impacted_india, "Not estimated");
  const affectedRows = normalizeAffectedGroups(cards.affected_groups?.groups || []);
  const ministry = cleanText(cards.policy_summary?.issuing_ministry, "Not estimated");
  const timelineSummary = cleanText(cards.policy_summary?.implementation_timeline, "Not estimated");
  const infLevel = inflationLevel(cards.economic_impact?.inflation_risk);

  const fdiImpact = cleanText(cards.global_impact?.fdi_impact, "Not estimated");
  const tradeImpact = cleanText(cards.global_impact?.trade_balance_impact, "Not estimated");
  const globalPosition = cleanText(cards.global_impact?.india_global_position, "Not estimated");
  const compareGlobal = cleanText(cards.global_impact?.comparison_usa_china_eu, "Not estimated");
  const imfReaction = cleanText(cards.global_impact?.world_bank_imf_reaction, "Not estimated");
  const compScore = cleanText(cards.global_impact?.competitiveness_score_change, "Not estimated");

  const protestGroups = toStringArray(cards.protest_risk?.likely_protesting_groups);
  const protestCities = toStringArray(cards.protest_risk?.high_risk_states_cities);
  const protestCases = toStringArray(cards.protest_risk?.historical_similar_protests);
  const protestParams = Array.isArray(cards.protest_risk?.parameter_breakdown)
    ? cards.protest_risk.parameter_breakdown
    : [];
  const protestTriggers = toStringArray(cards.protest_risk?.key_triggers);
  const protestVerdict = cards.protest_risk?.verdict;
  const protestProb =
    typeof cards.protest_risk?.protest_probability === "number"
      ? cards.protest_risk.protest_probability
      : null;
  const willProtest = cards.protest_risk?.will_protest_occur;

  const timelineItems = [
    { label: "Year 1", item: cards.timeline?.year_1 },
    { label: "Year 2–3", item: cards.timeline?.year_2_3 },
    { label: "Year 5", item: cards.timeline?.year_5 },
    { label: "Year 10", item: cards.timeline?.year_10 },
  ];

  const sections = [
    {
      id: "policy_summary",
      span: "lg:col-span-2",
      visible: isSectionVisible("policy_summary", 1),
      skeleton: (
        <LoadingReportCard
          icon={FileText}
          title="Policy Summary"
          subtitle="Executive overview and scope"
          variant="summary"
        />
      ),
      node: (
        <ReportCard
          icon={FileText}
          title="Policy Summary"
          subtitle="Executive overview and scope"
          score={cards.policy_summary?.confidence_score}
        >
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.5fr_1fr] lg:items-start border-t border-border/70 pt-4">
            <p className="text-[15px] leading-relaxed text-foreground/95">
              {summaryText}
            </p>
            <div className="space-y-3 border-t border-border/70 pt-4 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6">
              <div className="flex items-start gap-2.5">
                <UsersRound className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                <div className="min-w-0">
                  <p className="text-[11px] text-muted-foreground">Estimated reach</p>
                  <p className="text-xs font-medium text-foreground">{totalPeopleImpacted}</p>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <Building2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                <div className="min-w-0">
                  <p className="text-[11px] text-muted-foreground">Issuing authority</p>
                  <p className="text-xs font-medium text-foreground">{ministry}</p>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <CalendarClock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                <div className="min-w-0">
                  <p className="text-[11px] text-muted-foreground">Rollout timeline</p>
                  <p className="text-xs font-medium text-foreground">{timelineSummary}</p>
                </div>
              </div>
            </div>
          </div>
        </ReportCard>
      ),
    },
    {
      id: "economic_impact",
      span: "",
      visible: isSectionVisible("economic_impact", 2),
      skeleton: (
        <LoadingReportCard
          icon={BarChart3}
          title="Economic Impact"
          subtitle="Macroeconomic & fiscal outlook"
          variant="kpis"
        />
      ),
      node: (
        <ReportCard
          icon={BarChart3}
          title="Economic Impact"
          subtitle="Macroeconomic & fiscal outlook"
          score={cards.economic_impact?.confidence_score}
        >
          {/* Headline KPI split */}
          <div className="grid grid-cols-2 border-y border-border/70 divide-x divide-border/70 mb-4 -mx-6 px-0">
            <div className="px-6 py-4">
              <p className="text-[11px] font-medium text-muted-foreground">GDP change</p>
              <p
                className={`metric-value mt-1 flex items-center gap-1.5 text-xl font-semibold ${
                  gdpNum >= 0 ? "text-success" : "text-destructive"
                }`}
              >
                {gdpNum >= 0 ? (
                  <TrendingUp className="h-4 w-4 shrink-0" />
                ) : (
                  <TrendingDown className="h-4 w-4 shrink-0" />
                )}
                <span className="truncate">{cards.economic_impact?.gdp_impact_percent}</span>
              </p>
            </div>
            <div className="px-6 py-4">
              <p className="text-[11px] font-medium text-muted-foreground">Est. revenue</p>
              <p className="metric-value mt-1 text-xl font-semibold text-foreground truncate">
                {cards.economic_impact?.revenue_generated_inr_crores}
              </p>
            </div>
          </div>

          <dl className="divide-y divide-border/60 text-xs">
            <div className="flex items-start justify-between gap-4 py-2.5">
              <dt className="text-muted-foreground shrink-0">Employment</dt>
              <dd className="text-right font-medium text-foreground">{cards.economic_impact?.employment_impact_jobs}</dd>
            </div>
            <div className="flex items-start justify-between gap-4 py-2.5">
              <dt className="text-muted-foreground shrink-0">Required spend</dt>
              <dd className="text-right font-medium text-foreground">{cleanText(cards.economic_impact?.required_public_spend_inr, "Not estimated")}</dd>
            </div>
            <div className="flex items-start justify-between gap-4 py-2.5">
              <dt className="text-muted-foreground shrink-0">Tax collection</dt>
              <dd className="text-right text-foreground">{cards.economic_impact?.tax_collection_impact}</dd>
            </div>
            <div className="flex items-start justify-between gap-4 py-2.5">
              <dt className="text-muted-foreground shrink-0">Fiscal deficit</dt>
              <dd className="text-right text-foreground">{cards.economic_impact?.fiscal_deficit_impact}</dd>
            </div>
            <div className="flex items-center justify-between gap-4 pt-2.5">
              <dt className="text-muted-foreground shrink-0">Inflation risk</dt>
              <dd className="flex items-center gap-2.5">
                <span className="font-medium text-foreground">{cards.economic_impact?.inflation_risk}</span>
                <span className="flex gap-1" aria-hidden="true">
                  {[1, 2, 3].map((step) => (
                    <span
                      key={step}
                      className={`h-1.5 w-4 rounded-full ${
                        step <= infLevel
                          ? infLevel === 3
                            ? "bg-destructive"
                            : infLevel === 2
                              ? "bg-warning"
                              : "bg-success"
                          : "bg-secondary"
                      }`}
                    />
                  ))}
                </span>
              </dd>
            </div>
          </dl>
        </ReportCard>
      ),
    },
    {
      id: "affected_groups",
      span: "",
      visible: isSectionVisible("affected_groups", 3),
      skeleton: (
        <LoadingReportCard
          icon={Users}
          title="Affected Groups"
          subtitle="Cohorts winning or bearing cost"
          variant="rows"
        />
      ),
      node: (
        <ReportCard
          icon={Users}
          title="Affected Groups"
          subtitle="Cohorts winning or bearing cost"
          score={cards.affected_groups?.confidence_score}
        >
          <div className="divide-y divide-border/70 border-t border-border/70">
            {affectedRows.length === 0 ? (
              <p className="py-4 text-xs text-muted-foreground">No affected-group breakdown returned yet.</p>
            ) : affectedRows.map((item: AffectedGroupItem, idx: number) => {
              const normalized = normalizeStatus(item.status, item.reason);
              const isBenefited = normalized === "BENEFITED";
              return (
                <div
                  key={`${item.group_name || "group"}-${idx}`}
                  className="py-3 first:pt-3.5 last:pb-0"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${
                          isBenefited ? "bg-success" : "bg-destructive"
                        }`}
                      />
                      <span className="text-sm font-medium text-foreground truncate">
                        {item.group_name}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {item.population_impact_percent && (
                        <span className="metric-value text-xs text-muted-foreground">
                          {item.population_impact_percent}
                        </span>
                      )}
                      <span className={isBenefited ? "status-badge-positive" : "status-badge-negative"}>
                        {isBenefited ? "Benefited" : "Negatively Impacted"}
                      </span>
                    </div>
                  </div>
                  {(item.reason || item.estimated_population_count) && (
                    <p className="mt-1 pl-4 text-xs leading-relaxed text-muted-foreground">
                      {item.reason}
                      {item.reason && item.estimated_population_count && (
                        <span className="mx-1.5 text-border">·</span>
                      )}
                      {item.estimated_population_count && (
                        <span className="text-muted-foreground/80">
                          {item.estimated_population_count}
                        </span>
                      )}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </ReportCard>
      ),
    },
    {
      id: "timeline",
      span: "",
      visible: isSectionVisible("timeline", 4),
      skeleton: (
        <LoadingReportCard
          icon={Milestone}
          title="Horizon & Fiscal Estimate"
          subtitle="Projected rollout phases"
          variant="timeline"
        />
      ),
      node: (
        <ReportCard
          icon={Milestone}
          title="Horizon & Fiscal Estimate"
          subtitle="Projected rollout phases"
          score={cards.timeline?.confidence_score}
        >
          <div className="relative border-t border-border/70 pt-4">
            <div className="space-y-4">
              {timelineItems.map(({ label, item }, idx) => {
                const rawEst = item?.inr_crore_estimate || "";
                const financial = parseFinancialImpact(rawEst);
                const isNeutral = financial.type === "NEUTRAL";
                const isGain = financial.type === "PROFIT";
                const isLoss = financial.type === "LOSS";
                const dotClass = isNeutral
                  ? "bg-muted-foreground/50"
                  : isGain
                    ? "bg-success"
                    : isLoss
                      ? "bg-destructive"
                      : "bg-warning";
                const textClass = isNeutral
                  ? "text-muted-foreground"
                  : isGain
                    ? "text-success"
                    : isLoss
                      ? "text-destructive"
                      : "text-warning";
                const tagLabel =
                  financial.type === "PROFIT"
                    ? "GAIN"
                    : financial.type === "LOSS"
                      ? "LOSS"
                      : financial.type === "COST"
                        ? "COST"
                        : "";
                const moneyAmount = isNeutral ? (rawEst || "Not estimated") : financial.amount;

                return (
                  <div key={label} className="relative pl-6">
                    {idx < timelineItems.length - 1 && (
                      <span
                        aria-hidden="true"
                        className="absolute left-[5px] top-4 bottom-[-18px] w-px bg-border"
                      />
                    )}
                    <span
                      aria-hidden="true"
                      className={`absolute left-0 top-1.5 h-[11px] w-[11px] rounded-full border-2 border-card ${dotClass}`}
                    />
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="text-xs font-semibold text-foreground">{label}</p>
                      <span className={`inline-flex items-center gap-0.5 metric-value text-[11px] font-semibold ${textClass}`}>
                        {!isNeutral && (isGain ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />)}
                        {tagLabel ? `${tagLabel} ` : ""}{moneyAmount}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                      {item?.immediate_effect}
                    </p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground/75">
                      Adoption: {item?.adoption_or_growth}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </ReportCard>
      ),
    },
    {
      id: "protest_risk",
      span: "",
      visible: isSectionVisible("protest_risk", 5),
      skeleton: (
        <LoadingReportCard
          icon={ShieldAlert}
          title="Protest Risk"
          subtitle="Social friction & precedent scan"
          variant="kpis"
        />
      ),
      node: (
        <ReportCard
          icon={ShieldAlert}
          title="Protest Risk"
          subtitle="Social friction & precedent scan"
          score={cards.protest_risk?.confidence_score}
        >
          <div className="border-t border-border/70 pt-4">
            <div className="flex items-end justify-between gap-4 mb-2">
              <div className="flex items-baseline gap-2">
                <span className={`metric-value text-4xl font-semibold leading-none ${risk.textClass}`}>
                  {protestScore}
                </span>
                <span className="metric-value text-sm text-muted-foreground">/ 10</span>
                {protestProb !== null && (
                  <span className="metric-value text-xs text-muted-foreground ml-1">
                    ({protestProb}% likelihood)
                  </span>
                )}
              </div>
              <span className={risk.badgeClass}>
                {willProtest === true
                  ? "Protest Likely"
                  : willProtest === false
                    ? "Protest Unlikely"
                    : risk.label}
              </span>
            </div>

            {protestVerdict && (
              <p className="text-xs text-foreground/85 mb-3">{protestVerdict}</p>
            )}

            {/* 10-step discrete gauge */}
            <div className="grid grid-cols-10 gap-1 mb-4" role="img" aria-label={`Protest risk ${protestScore} out of 10`}>
              {Array.from({ length: 10 }).map((_, i) => {
                const filled = i < protestScore;
                const segColor =
                  i >= 7 ? "bg-destructive" : i >= 3 ? "bg-warning" : "bg-success";
                return (
                  <span
                    key={i}
                    className={`h-2 rounded-[2px] transition-colors ${
                      filled ? segColor : "bg-secondary"
                    }`}
                  />
                );
              })}
            </div>

            {/* Real 7-parameter breakdown */}
            {protestParams.length > 0 && (
              <div className="mb-4 space-y-2 border-t border-border/60 pt-3.5">
                <p className="text-[11px] font-medium text-muted-foreground mb-2">
                  Weighted parameter breakdown
                </p>
                {protestParams.map((p) => {
                  const barTone =
                    p.score >= 7 ? "bg-destructive" : p.score >= 4 ? "bg-warning" : "bg-success";
                  return (
                    <div key={p.key} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="text-foreground/90 truncate">
                          {p.label}
                          <span className="text-muted-foreground/70 ml-1">({p.weight}%)</span>
                        </span>
                        <span className="metric-value font-medium text-foreground shrink-0">
                          {p.score}/10
                        </span>
                      </div>
                      <div className="h-1 w-full overflow-hidden rounded-full bg-secondary">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${barTone}`}
                          style={{ width: `${Math.max(0, Math.min(100, p.score * 10))}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <dl className="divide-y divide-border/60 text-xs">
              {protestTriggers.length > 0 && (
                <div className="py-2.5">
                  <dt className="text-[11px] font-medium text-muted-foreground mb-1">
                    Key triggers
                  </dt>
                  <dd className="text-foreground leading-relaxed">
                    {protestTriggers.join(" · ")}
                  </dd>
                </div>
              )}
              <div className="py-2.5">
                <dt className="text-[11px] font-medium text-muted-foreground mb-1">
                  At-risk groups
                </dt>
                <dd className="text-foreground leading-relaxed">
                  {protestGroups.length
                    ? protestGroups.join(", ")
                    : "None flagged"}
                </dd>
              </div>
              <div className="py-2.5">
                <dt className="text-[11px] font-medium text-muted-foreground mb-1">
                  Hotspot regions
                </dt>
                <dd className="text-foreground leading-relaxed">
                  {protestCities.length
                    ? protestCities.join(", ")
                    : "No major hotspot regions flagged"}
                </dd>
              </div>
              <div className="pt-2.5">
                <dt className="text-[11px] font-medium text-muted-foreground mb-1">
                  Historical precedents
                </dt>
                <dd className="text-muted-foreground leading-relaxed">
                  {protestCases.length
                    ? protestCases.join(" · ")
                    : "No close historical protest precedent retrieved."}
                </dd>
              </div>
            </dl>
          </div>
        </ReportCard>
      ),
    },
    {
      id: "global_impact",
      span: "lg:col-span-2",
      visible: isSectionVisible("global_impact", 6),
      skeleton: (
        <LoadingReportCard
          icon={Globe}
          title="Global Standing"
          subtitle="International perception & competitiveness"
          variant="grid"
        />
      ),
      node: (
        <ReportCard
          icon={Globe}
          title="Global Standing"
          subtitle="International perception & competitiveness"
          score={cards.global_impact?.confidence_score}
        >
          <div className="grid grid-cols-1 gap-x-8 gap-y-4 border-t border-border/70 pt-4 sm:grid-cols-2 lg:grid-cols-3">
            {[
              { label: "FDI outlook", value: fdiImpact },
              { label: "Trade balance", value: tradeImpact },
              { label: "Global position", value: globalPosition },
              { label: "vs USA / China / EU", value: compareGlobal },
              { label: "World Bank / IMF", value: imfReaction },
              { label: "Competitiveness", value: compScore, highlight: true },
            ].map((row) => (
              <div key={row.label} className="space-y-1">
                <p className="text-[11px] font-medium text-muted-foreground">{row.label}</p>
                <p
                  className={`text-xs leading-relaxed ${
                    row.highlight ? "metric-value font-semibold text-accent" : "text-foreground"
                  }`}
                >
                  {row.value}
                </p>
              </div>
            ))}
          </div>
        </ReportCard>
      ),
    },
    {
      id: "improvements",
      span: "lg:col-span-2",
      visible: isSectionVisible("improvements", 7),
      skeleton: (
        <LoadingReportCard
          icon={Sparkles}
          title="Recommended Improvements"
          subtitle="Actionable revisions to reduce risk and improve outcomes"
          variant="options"
        />
      ),
      node: (
        <ReportCard
          icon={Sparkles}
          title="Recommended Improvements"
          subtitle="Actionable revisions to reduce risk and improve outcomes"
          score={cards.improvements?.confidence_score}
        >
          <div className="border-t border-border/70 pt-4 space-y-5">
            {(cards.improvements?.three_bold_improvements || []).length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                {(cards.improvements?.three_bold_improvements || []).slice(0, 3).map((item, idx) => (
                  <div
                    key={idx}
                    className="border-l-2 border-success pl-4 py-0.5 space-y-1"
                  >
                    <p className="metric-value text-[11px] font-semibold text-success">
                      Option 0{idx + 1}
                    </p>
                    <p className="text-xs leading-relaxed text-foreground">{item}</p>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 border-t border-border/70 pt-4 text-xs">
              <div>
                <p className="text-[11px] font-medium text-muted-foreground mb-1">
                  Lower-risk modified policy
                </p>
                <p className="leading-relaxed text-foreground">
                  {cards.improvements?.lower_protest_risk_modified_version}
                </p>
              </div>
              <div className="md:border-l md:border-border/70 md:pl-6">
                <p className="text-[11px] font-medium text-muted-foreground mb-1">
                  Phased rollout strategy
                </p>
                <p className="leading-relaxed text-foreground">
                  {cards.improvements?.phased_rollout_recommendation}
                </p>
              </div>
            </div>
          </div>
        </ReportCard>
      ),
    },
  ];

  const pendingCount = readySections
    ? sections.filter((s) => !readySections.includes(s.id)).length
    : 0;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
      {sections.map((section) => {
        if (section.visible) {
          return (
            <div key={section.id} className={`${section.span} animate-fade-in-up`}>
              {section.node}
            </div>
          );
        }
        if (streaming) {
          return (
            <div key={`${section.id}-loading`} className={section.span}>
              {section.skeleton}
            </div>
          );
        }
        return null;
      })}
      {streaming && pendingCount > 0 && (
        <div className="lg:col-span-2 flex items-center gap-3 rounded-xl border border-dashed border-border bg-surface-subtle px-5 py-3.5 text-xs text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-accent shrink-0" />
          <span>
            Loading remaining report cards ({sections.length - pendingCount}/{sections.length} ready)...
          </span>
        </div>
      )}
    </div>
  );
}
