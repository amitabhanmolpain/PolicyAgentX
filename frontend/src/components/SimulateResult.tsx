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

function LoadingReportCard({
  title,
  variant = "rows",
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  subtitle?: string;
  variant?: "summary" | "kpis" | "rows" | "timeline" | "grid" | "options";
}) {
  // Clean Skeleton Screen Card with synchronized full-card shimmer (Dark & Light theme)
  const mediaHeight =
    variant === "summary" || variant === "options"
      ? "h-20"
      : variant === "grid"
        ? "h-16"
        : "h-24";

  return (
    <article
      className="skeleton-card flex flex-col"
      aria-busy="true"
      aria-label={`${title} loading`}
    >
      {/* Top soft rectangular block */}
      <div className={`skeleton-media w-full ${mediaHeight}`} aria-hidden="true" />

      {/* Calm grouped horizontal skeleton lines + bottom circle & meta lines */}
      <div className="flex flex-1 flex-col justify-between gap-5 p-6">
        <div className="space-y-4">
          <div className="space-y-2">
            <div className="skeleton-block h-2.5 w-full rounded-sm" />
            <div className="skeleton-block h-2.5 w-[92%] rounded-sm" />
          </div>

          <div className="space-y-2">
            <div className="skeleton-block h-2.5 w-full rounded-sm" />
            <div className="skeleton-block h-2.5 w-[86%] rounded-sm" />
            {variant !== "summary" && variant !== "options" && (
              <div className="skeleton-block h-2.5 w-[74%] rounded-sm" />
            )}
          </div>

          <div className="skeleton-block h-2.5 w-full rounded-sm" />
        </div>

        {/* Bottom circular avatar/icon placeholder + 2 short meta bars */}
        <div className="flex items-center gap-3 pt-1">
          <div className="skeleton-block h-9 w-9 shrink-0 rounded-full" />
          <div className="flex-1 space-y-2">
            <div className="skeleton-block h-2.5 w-32 rounded-sm" />
            <div className="skeleton-block h-2.5 w-24 rounded-sm" />
          </div>
        </div>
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

function shortParamLabel(keyOrLabel: string): string {
  const s = keyOrLabel.toLowerCase();
  if (s.includes("economic") || s.includes("livelihood")) return "Income & jobs";
  if (s.includes("targeted") || s.includes("harm") || s.includes("direction")) return "Who is hurt";
  if (s.includes("mobiliz")) return "Can organize";
  if (s.includes("identity") || s.includes("constitution") || s.includes("communal")) return "Identity & rights";
  if (s.includes("geographic") || s.includes("rollout") || s.includes("concentrat")) return "Region focus";
  if (s.includes("consult") || s.includes("trust")) return "Trust gap";
  if (s.includes("precedent") || s.includes("historical")) return "Past protests";
  return keyOrLabel.replace(/\s*\(\d+%\)\s*/g, "").trim();
}

function cleanPrecedent(raw: string): string {
  const text = (raw || "").trim();
  if (!text) return "";
  // Extract readable filename from [ ... | SRC=Foo_Bar_2024.pdf ] if present
  const srcMatch = text.match(/SRC=([^\]|\s]+)/i);
  const srcLabel = srcMatch
    ? srcMatch[1]
        .replace(/\.pdf$/i, "")
        .replace(/\.txt$/i, "")
        .replace(/[_-]+/g, " ")
        .trim()
    : "";
  // Strip raw bracket metadata tags like [SIM=0.45 | CATEGORY=... | SRC=...]
  const body = text
    .replace(/\[[^\]]*(?:SIM=|CATEGORY=|SEVERITY=|HIGHLIGHT=|SRC=)[^\]]*\]/gi, "")
    .replace(/\s+/g, " ")
    .trim();

  const snippet = body.length > 96 ? `${body.slice(0, 93).replace(/\s+\S*$/, "")}…` : body;
  if (srcLabel && snippet) return `${srcLabel}: ${snippet}`;
  return snippet || srcLabel;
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
  const protestCases = toStringArray(cards.protest_risk?.historical_similar_protests)
    .map(cleanPrecedent)
    .filter(Boolean)
    .slice(0, 3);
  const protestParams = Array.isArray(cards.protest_risk?.parameter_breakdown)
    ? cards.protest_risk.parameter_breakdown
    : [];
  const protestTriggers = toStringArray(cards.protest_risk?.key_triggers).slice(0, 4);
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
          variant="kpis"
        />
      ),
      node: (
        <ReportCard
          icon={ShieldAlert}
          title="Protest Risk"
          subtitle="Simple risk summary"
          score={cards.protest_risk?.confidence_score}
        >
          <div className="border-t border-border/70 pt-4 space-y-4">
            {/* Score + verdict */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-baseline gap-1.5">
                  <span className={`metric-value text-4xl font-semibold leading-none ${risk.textClass}`}>
                    {protestScore}
                  </span>
                  <span className="metric-value text-sm text-muted-foreground">/ 10</span>
                  {protestProb !== null && (
                    <span className="metric-value text-xs text-muted-foreground ml-1.5">
                      {protestProb}%
                    </span>
                  )}
                </div>
                <span className={risk.badgeClass}>
                  {willProtest === true
                    ? "Likely"
                    : willProtest === false
                      ? "Unlikely"
                      : risk.label}
                </span>
              </div>

              {protestVerdict && (
                <p className="text-xs text-foreground/90">{protestVerdict}</p>
              )}

              {/* 10-step gauge */}
              <div className="grid grid-cols-10 gap-1 pt-0.5" role="img" aria-label={`Protest risk ${protestScore} out of 10`}>
                {Array.from({ length: 10 }).map((_, i) => {
                  const filled = i < protestScore;
                  const segColor =
                    i >= 7 ? "bg-destructive" : i >= 3 ? "bg-warning" : "bg-success";
                  return (
                    <span
                      key={i}
                      className={`h-1.5 rounded-[2px] ${filled ? segColor : "bg-secondary"}`}
                    />
                  );
                })}
              </div>
            </div>

            {/* Clean short risk-factor bars */}
            {protestParams.length > 0 && (
              <div className="space-y-2 border-t border-border/60 pt-3.5">
                <p className="text-[11px] font-medium text-muted-foreground">Risk factors</p>
                <div className="space-y-2">
                  {protestParams.map((p) => {
                    const barTone =
                      p.score >= 7 ? "bg-destructive" : p.score >= 4 ? "bg-warning" : "bg-success";
                    return (
                      <div key={p.key} className="grid grid-cols-[120px_1fr_32px] items-center gap-2.5 text-[11px]">
                        <span className="text-foreground/90 truncate">
                          {shortParamLabel(p.label || p.key)}
                        </span>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${barTone}`}
                            style={{ width: `${Math.max(0, Math.min(100, p.score * 10))}%` }}
                          />
                        </div>
                        <span className="metric-value text-right font-medium text-foreground">
                          {p.score}/10
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Simple scannable points */}
            <ul className="space-y-3 border-t border-border/60 pt-3.5 text-xs">
              {protestTriggers.length > 0 && (
                <li className="space-y-1">
                  <p className="text-[11px] font-medium text-muted-foreground">Triggers</p>
                  <ul className="list-disc pl-4 space-y-0.5 text-foreground/90">
                    {protestTriggers.map((t, i) => (
                      <li key={i}>{t}</li>
                    ))}
                  </ul>
                </li>
              )}

              <li className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-muted-foreground">Groups</span>
                <div className="flex flex-wrap justify-end gap-1.5">
                  {protestGroups.length ? (
                    protestGroups.map((g, i) => (
                      <span key={i} className="status-badge-neutral">{g}</span>
                    ))
                  ) : (
                    <span className="text-muted-foreground">None</span>
                  )}
                </div>
              </li>

              <li className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-muted-foreground">Regions</span>
                <div className="flex flex-wrap justify-end gap-1.5">
                  {protestCities.length ? (
                    protestCities.map((c, i) => (
                      <span key={i} className="status-badge-neutral">{c}</span>
                    ))
                  ) : (
                    <span className="text-muted-foreground">None</span>
                  )}
                </div>
              </li>

              {protestCases.length > 0 && (
                <li className="space-y-1 pt-0.5">
                  <p className="text-[11px] font-medium text-muted-foreground">Past cases</p>
                  <ul className="list-disc pl-4 space-y-1 text-muted-foreground leading-snug">
                    {protestCases.map((c, i) => (
                      <li key={i}>{c}</li>
                    ))}
                  </ul>
                </li>
              )}
            </ul>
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
