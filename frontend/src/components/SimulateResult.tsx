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

function loadingSkeleton() {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
      <div className="lg:col-span-2 h-40 rounded-xl border border-border bg-card animate-pulse" />
      {Array.from({ length: 4 }).map((_, idx) => (
        <div key={idx} className="h-56 rounded-xl border border-border bg-card animate-pulse" />
      ))}
    </div>
  );
}

function cleanText(value: string | undefined, fallback = "Not available"): string {
  const text = (value || "").replace(/\s+/g, " ").trim();
  if (!text) return fallback;

  const bad = [
    "to be determined from policy text",
    "policy-related opposition groups",
    "high-sensitivity urban centers",
    "issue-specific protest precedents",
    "requires policy benchmarking",
    "sector-dependent",
    "n/a",
    "not applicable",
    "requires",
    "depends on",
  ];

  const lower = text.toLowerCase();
  if (bad.some((item) => lower === item || lower.includes(item))) {
    return fallback;
  }

  return text;
}

function inferPopulationEstimate(policyText: string, groupName?: string): string {
  const text = `${policyText || ""} ${groupName || ""}`.toLowerCase();

  if (/(farm|agri|kisan|rural)/.test(text)) return "About 8-10 crore people";
  if (/(reservation|quota|sc|st|obc|minorit)/.test(text)) return "About 20-30 crore people";
  if (/(tax|gst|middle class|urban)/.test(text)) return "About 12-25 crore people";
  if (/(immigrant|migrant)/.test(text)) return "About 50 lakh to 1 crore people";
  if (/(women|child)/.test(text)) return "About 60 crore people";

  return "Estimated by policy scope";
}

function polishSummary(text: string | undefined, policyText: string | undefined): string {
  const raw = (text || "").trim();
  if (!raw) {
    return `This policy covers: ${(policyText || "a government policy").slice(0, 150)}.`;
  }

  const cleaned = raw
    .replace(/^policy under analysis:\s*/i, "")
    .replace(/^this policy/i, "This policy")
    .replace(/\s+/g, " ")
    .trim();

  if (!/[.!?]$/.test(cleaned)) {
    return `${cleaned}.`;
  }
  return cleaned;
}

function inferMinistry(policyText: string): string {
  const text = (policyText || "").toLowerCase();
  if (/(farm|agri|kisan|crop|rural)/.test(text)) return "Ministry of Agriculture";
  if (/(tax|gst|duty|levy|revenue|budget)/.test(text)) return "Ministry of Finance";
  if (/(health|hospital|medicine|covid|vaccine)/.test(text)) return "Ministry of Health";
  if (/(education|school|student|skill|exam|college)/.test(text)) return "Ministry of Education";
  if (/(job|employment|labour|wage|reservation|quota)/.test(text)) return "Ministry of Labour";
  if (/(road|highway|transport|vehicle)/.test(text)) return "Ministry of Road Transport";
  if (/(energy|coal|power|electricity)/.test(text)) return "Ministry of Power";
  return "Relevant Central / State Ministry";
}

function inferTimeline(policyText: string): string {
  const text = (policyText || "").toLowerCase();
  if (/(pilot|phase|phased|rollout)/.test(text)) return "6-month pilot, then phased expansion";
  if (/(immediate|urgent|emergency)/.test(text)) return "Rapid rollout; reviews at 3 & 12 months";
  return "Gradual rollout with periodic reviews";
}

function normalizeStatus(status: string | undefined, reason: string | undefined): "BENEFITED" | "OPPRESSED" {
  const s = (status || "").toUpperCase();
  const r = (reason || "").toLowerCase();
  if (s.includes("BENEFIT")) return "BENEFITED";
  if (s.includes("OPPRESS") || s.includes("HARM") || s.includes("SUFFER") || s.includes("NEGAT")) return "OPPRESSED";
  if (/(gain|benefit|support|improv|access)/.test(r)) return "BENEFITED";
  return "OPPRESSED";
}

function inferAffectedGroups(policyText: string, existing: AffectedGroupItem[]): AffectedGroupItem[] {
  const text = (policyText || "").toLowerCase();
  const groups: AffectedGroupItem[] = [];
  const cleanedExisting = (existing || [])
    .map((g) => ({
      group_name: cleanText(g.group_name, ""),
      population_impact_percent: cleanText(g.population_impact_percent, "10-20%"),
      estimated_population_count: cleanText(g.estimated_population_count, ""),
      status: normalizeStatus(g.status, g.reason),
      reason: cleanText(g.reason, "Impact depends on execution quality."),
    }))
    .filter((g) => g.group_name.length > 2 && !/policy-related|unknown|generic/i.test(g.group_name || ""));

  if (cleanedExisting.length > 0) {
    return cleanedExisting.slice(0, 8);
  }

  const add = (
    group_name: string,
    status: string,
    reason: string,
    population_impact_percent: string,
    estimated_population_count?: string
  ) => {
    groups.push({
      group_name,
      status: normalizeStatus(status, reason),
      reason,
      population_impact_percent,
      estimated_population_count,
    });
  };

  if (/(farm|agri|kisan|rural)/.test(text)) {
    add("Farmers", "BENEFITED", "Directly helped by farm policy.", "20-35%", "About 8-10 crore people");
    add("Urban Consumers", "OPPRESSED", "Prices may rise if farm input costs increase.", "10-18%", "About 45-60 crore people");
  }

  if (/(reservation|quota|jobs|employment|recruitment)/.test(text)) {
    add("Reserved Groups", "BENEFITED", "Expanded access to employment opportunities.", "8-20%", "About 25-35 crore people");
    add("General Category", "OPPRESSED", "Faces tighter seat or job competition.", "12-25%", "About 50-65 crore people");
    add("Job Seekers", "BENEFITED", "Broader formal hiring pipeline.", "10-15%", "About 30-40 crore people");
  }

  if (/(tax|gst|levy|duty|revenue)/.test(text)) {
    add("Middle Class", "OPPRESSED", "Higher indirect or direct tax burden.", "25-40%", "About 12-25 crore people");
    add("Low-Income Households", "BENEFITED", "Tax revenue may fund targeted welfare.", "20-35%", "About 35-50 crore people");
    add("High Earners", "OPPRESSED", "Higher contribution to public revenue.", "2-5%", "About 1-3 crore people");
  }

  if (/(women|child|minorit|sc|st|obc)/.test(text)) {
    add("Women / Children / Minorities", "BENEFITED", "Directly targeted for support.", "15-45%", "About 60-70 crore people");
  }

  if (groups.length === 0) {
    add("Low & Lower-Middle Income", "BENEFITED", "Primary recipients of welfare spending.", "15-30%", "About 40-55 crore people");
    add("Middle Class", "OPPRESSED", "May absorb incremental fiscal costs.", "10-20%", "About 12-25 crore people");
    add("Formal & Informal Workers", "BENEFITED", "Improved job market and services.", "8-16%", "About 25-35 crore people");
  }

  return [...cleanedExisting, ...groups]
    .reduce((acc: AffectedGroupItem[], cur) => {
      if (!acc.some((x) => (x.group_name || "").toLowerCase() === (cur.group_name || "").toLowerCase())) {
        acc.push(cur);
      }
      return acc;
    }, [])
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
  const totalPeopleImpacted = cleanText(
    cards.policy_summary?.total_people_impacted_india,
    inferPopulationEstimate(results?.policy_text || "", cards.affected_groups?.groups?.[0]?.group_name)
  );
  const affectedRows = inferAffectedGroups(results?.policy_text || "", cards.affected_groups?.groups || []);
  const ministry = cleanText(cards.policy_summary?.issuing_ministry, inferMinistry(results?.policy_text || ""));
  const timelineSummary = cleanText(cards.policy_summary?.implementation_timeline, inferTimeline(results?.policy_text || ""));
  const infLevel = inflationLevel(cards.economic_impact?.inflation_risk);

  const fdiImpact = cleanText(cards.global_impact?.fdi_impact, "Moderate impact, depends on execution confidence");
  const tradeImpact = cleanText(cards.global_impact?.trade_balance_impact, "Limited short-term effect; sector-specific over time");
  const globalPosition = cleanText(cards.global_impact?.india_global_position, "Incremental improvement with disciplined rollout");
  const compareGlobal = cleanText(cards.global_impact?.comparison_usa_china_eu, "Comparable to mixed international policy outcomes");
  const imfReaction = cleanText(cards.global_impact?.world_bank_imf_reaction, "Constructive if fiscal sustainability is maintained");
  const compScore = cleanText(cards.global_impact?.competitiveness_score_change, "+0.2 to +0.8 (scenario range)");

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
      node: (
        <ReportCard
          icon={Users}
          title="Affected Groups"
          subtitle="Cohorts winning or bearing cost"
          score={cards.affected_groups?.confidence_score}
        >
          <div className="divide-y divide-border/70 border-t border-border/70">
            {affectedRows.map((item: AffectedGroupItem, idx: number) => {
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
                      <span className="metric-value text-xs text-muted-foreground">
                        {item.population_impact_percent}
                      </span>
                      <span className={isBenefited ? "status-badge-positive" : "status-badge-negative"}>
                        {isBenefited ? "Benefited" : "Impacted"}
                      </span>
                    </div>
                  </div>
                  <p className="mt-1 pl-4 text-xs leading-relaxed text-muted-foreground">
                    {cleanText(item.reason, "Impact depends on execution quality.")}
                    <span className="mx-1.5 text-border">·</span>
                    <span className="text-muted-foreground/80">
                      {cleanText(
                        item.estimated_population_count,
                        inferPopulationEstimate(results?.policy_text || "", item.group_name)
                      )}
                    </span>
                  </p>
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
                    : "Likely opposition and affected cohorts"}
                </dd>
              </div>
              <div className="py-2.5">
                <dt className="text-[11px] font-medium text-muted-foreground mb-1">
                  Hotspot regions
                </dt>
                <dd className="text-foreground leading-relaxed">
                  {protestCities.length
                    ? protestCities.join(", ")
                    : "Major urban centers and sensitive districts"}
                </dd>
              </div>
              <div className="pt-2.5">
                <dt className="text-[11px] font-medium text-muted-foreground mb-1">
                  Historical precedents
                </dt>
                <dd className="text-muted-foreground leading-relaxed">
                  {protestCases.length
                    ? protestCases.join(" · ")
                    : "Farmer protests, quota movements, and subsidy transitions"}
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
      {sections.map((section) =>
        section.visible ? (
          <div
            key={section.id}
            className={`${section.span} animate-fade-in-up`}
          >
            {section.node}
          </div>
        ) : null
      )}
      {streaming && pendingCount > 0 && (
        <div className="lg:col-span-2 flex items-center gap-3 rounded-xl border border-dashed border-border bg-surface-subtle px-5 py-4 text-xs text-muted-foreground">
          <span className="h-2 w-2 rounded-full bg-accent animate-pulse" />
          <span>
            Streaming remaining report sections ({sections.length - pendingCount}/{sections.length} ready)...
          </span>
        </div>
      )}
    </div>
  );
}
