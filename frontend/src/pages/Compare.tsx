import { useState, useEffect } from "react";
import { motion } from "framer-motion";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  LineChart,
  Line,
} from "recharts";
import { Award, Loader2, AlertCircle, AlertTriangle, CheckCircle2, X } from "lucide-react";
import { Link } from "react-router-dom";
import { getHistory, improvePolicy, simulatePolicy, FrontendCardsPayload } from "@/lib/api";
import { useToast } from "@/hooks/use-toast";

interface PolicyMetrics {
  inflation_impact: number;
  gdp_growth: number;
  employment_change: number;
  sentiment_score: number;
  economic_impact: string;
  social_impact: string;
  business_impact: string;
  government_impact: string;
}

type InnovationBlock = {
  original: string;
  upgrade: string;
  benefit: string;
  why_it_wins?: string;
};

interface ComparisonData {
  original_policy: string;
  improved_policy: string;
  improved_policy_name?: string;
  original_metrics: PolicyMetrics;
  improved_metrics: PolicyMetrics;
  improvements: {
    gdp_improvement: number;
    employment_improvement: number;
    inflation_improvement: number;
    sentiment_improvement: number;
  };
  innovation_blocks?: InnovationBlock[];
  improved_policy_points?: string[];
  original_policy_cons?: string[];
  original_summary?: string;
  improved_summary?: string;
  groq_error?: string | null;
}

const tooltipStyle = {
  background: "hsl(var(--chart-tooltip-bg))",
  border: "1px solid hsl(var(--chart-tooltip-border))",
  borderRadius: "6px",
  color: "hsl(var(--chart-tooltip-text))",
  fontSize: 12,
};

const sanitizeText = (text: string) => {
  return (text || "")
    .replace(/[\u2022\u25CF\u25A0\u2605\u2713\u2714]/g, " ")
    .replace(/[^\w\s.,:%()\-\n]/g, " ")
    .replace(/[ \t]+/g, " ")
    .trim();
};

const simpleStem = (word: string): string => {
  let token = (word || "").toLowerCase().replace(/[^a-z]/g, "");
  const suffixes = ["ingly", "edly", "ment", "tion", "sion", "ance", "ence", "ing", "ed", "ly", "es", "s"];
  for (const suffix of suffixes) {
    if (token.endsWith(suffix) && token.length > suffix.length + 2) {
      token = token.slice(0, -suffix.length);
      break;
    }
  }
  return token;
};

const tokenizeAndStem = (text: string): string[] => {
  return ((text || "").match(/[a-zA-Z]+/g) || []).map(simpleStem).filter(Boolean);
};

const countStemMatches = (text: string, keywords: string[]): number => {
  const stems = tokenizeAndStem(text);
  const keywordStems = new Set(keywords.map(simpleStem));
  return stems.reduce((acc, stem) => acc + (keywordStems.has(stem) ? 1 : 0), 0);
};

const toPolicyPoints = (text: string): string[] => {
  const lines = sanitizeText(text)
    .split("\n")
    .map((line) => line.replace(/^\s*[-*#>\d.)]+\s*/, "").trim())
    .filter((line) => line.length > 20);

  if (lines.length >= 3) {
    return Array.from(new Set(lines)).slice(0, 8);
  }

  const sentencePoints = sanitizeText(text)
    .split(/(?<=[.!?])\s+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 20);

  return Array.from(new Set(sentencePoints)).slice(0, 8);
};

const toSimplePolicySummary = (text: string): string => {
  const cleaned = (text || "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/#+\s*/g, " ")
    .replace(/\*\*/g, " ")
    .replace(/\*/g, " ")
    .replace(/`/g, " ")
    .replace(/\btitle\s*:/gi, " ")
    .replace(/\bpolicy title\s*:/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

  const plain = sanitizeText(cleaned).replace(/\s+/g, " ").trim();

  const sentences = plain
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 20)
    .slice(0, 2);

  if (sentences.length > 0) return sentences.join(" ");
  if (plain.length > 0) return plain.slice(0, 220);

  return "This policy explains the main goal, who is affected, and how implementation can happen in India.";
};

const normalizeDisplayText = (text: string): string => {
  return (text || "").replace(/_/g, " ").replace(/\s+/g, " ").trim();
};

const isControversialPolicy = (text: string): boolean => {
  const controversialKeywords = [
    "removal", "expulsion", "ban", "discriminat", "religion", "communal", "riot", "violence",
    "caste", "hindu", "muslim", "christian", "sikh", "buddha", "jew", "minority", "majority",
    "ethnic", "racial", "persecution", "genocide", "massacre", "pogrom", "cleansing",
    "sectarian", "religious hatred", "religious conflict", "communal violence", "riots",
    "targeted killing", "targeted attack", "religious targeting", "faith-based discrimination",
    "anti-semitism", "islamophobia", "hinduphobia", "christianophobia", "religious intolerance",
  ];

  const lower = (text || "").toLowerCase();
  return controversialKeywords.some((keyword) => lower.includes(keyword));
};

const getDisruptionRiskAssessment = (
  policy: string,
  metrics: PolicyMetrics
): { riskLevel: "critical" | "high" | "medium" | "low"; reasons: string[] } => {
  const risks: string[] = [];
  let riskLevel: "critical" | "high" | "medium" | "low" = "low";

  if (isControversialPolicy(policy)) {
    riskLevel = "critical";
    risks.push("Contains controversial language that can trigger communal violence or riots.");
  }

  if (metrics.sentiment_score < 30) {
    if (riskLevel === "low") riskLevel = "high";
    risks.push("Extremely negative public sentiment—high risk of mass protest and social unrest.");
  } else if (metrics.sentiment_score < 50) {
    if (riskLevel === "low") riskLevel = "medium";
    risks.push("Low public sentiment—may trigger resistance and community backlash.");
  }

  if (metrics.employment_change < -5) {
    if (riskLevel === "low") riskLevel = "medium";
    risks.push("Severe job losses could spark labor strikes and economic disruption.");
  }

  if (metrics.inflation_impact > 3) {
    if (riskLevel === "low") riskLevel = "medium";
    risks.push("High inflation may cause public anger over cost-of-living increases.");
  }

  return { riskLevel, reasons: risks.length > 0 ? risks : ["Policy appears stable with manageable implementation risk."] };
};

const getDynamicBenefitText = (upgrade: string, metrics: PolicyMetrics): string => {
  const normalized = normalizeDisplayText(upgrade).toLowerCase();
  const reasons: string[] = [];

  if (/(target|eligib|focus|segment|prioriti)/.test(normalized)) {
    reasons.push("Improves targeting so benefits reach the intended group.");
  }
  if (/(monitor|track|audit|review|dashboard|compliance|verification)/.test(normalized)) {
    reasons.push("Adds accountability through measurable tracking and verification.");
  }
  if (/(digital|online|portal|platform|data|ai|automation)/.test(normalized)) {
    reasons.push("Improves delivery speed and reduces manual leakage.");
  }
  if (/(local|district|state|community|panchayat|municipal|decentral)/.test(normalized)) {
    reasons.push("Strengthens local implementation and adoption.");
  }

  if (metrics.sentiment_score >= 65) reasons.push("Supports stronger public trust and acceptance.");
  if (metrics.gdp_growth >= 1) reasons.push("Improves macroeconomic upside versus the baseline.");
  if (metrics.inflation_impact <= 0.5) reasons.push("Helps keep inflation pressure under control.");

  if (reasons.length > 0) return reasons.slice(0, 2).join(" ");
  return "Provides a clearer execution path with better outcomes than the baseline policy.";
};

const getInnovationBlocks = (originalText: string, improvedText: string, metrics: PolicyMetrics): InnovationBlock[] => {
  const lines = sanitizeText(improvedText)
    .split(/\n+/)
    .map((line) => line.replace(/^\s*[-*#>\d.)]+\s*/, "").trim())
    .filter((line) => line.length > 25);

  const blocks: InnovationBlock[] = [];
  let current: InnovationBlock | null = null;

  for (const line of lines) {
    const originalMatch = line.match(/^Original\s*:\s*(.+)$/i);
    const upgradeMatch = line.match(/^Upgrade\s*:\s*(.+)$/i);
    const benefitMatch = line.match(/^Benefit\s*:\s*(.+)$/i);

    if (originalMatch) {
      if (current && (current.original || current.upgrade || current.benefit)) blocks.push(current);
      current = { original: normalizeDisplayText(originalMatch[1]), upgrade: "", benefit: "" };
      continue;
    }

    if (upgradeMatch && current) {
      current.upgrade = normalizeDisplayText(upgradeMatch[1]);
      continue;
    }

    if (benefitMatch && current) {
      current.benefit = normalizeDisplayText(benefitMatch[1]);
      continue;
    }

    if (/^(policy name|execution blueprint|expected measurable outcomes|tech\/ai edge)\s*:/i.test(line)) {
      continue;
    }

    if (current && !current.upgrade) current.upgrade = normalizeDisplayText(line);
    else if (current && !current.benefit) current.benefit = normalizeDisplayText(line);
  }

  if (current && (current.original || current.upgrade || current.benefit)) blocks.push(current);

  const parsed = blocks
    .map((block) => ({
      original: block.original,
      upgrade: block.upgrade,
      benefit: block.benefit || getDynamicBenefitText(block.upgrade, metrics),
    }))
    .filter((block) => block.upgrade.length > 0)
    .slice(0, 3);

  if (parsed.length > 0) return parsed;

  const originalPoints = toPolicyPoints(originalText);
  const improvedPoints = toPolicyPoints(improvedText);
  const maxCount = Math.max(1, Math.min(3, Math.max(originalPoints.length, improvedPoints.length)));

  return Array.from({ length: maxCount }).map((_, index) => {
    const sourceOriginal = originalPoints[index] || originalPoints[0] || normalizeDisplayText(toSimplePolicySummary(originalText));
    const sourceUpgrade = improvedPoints[index] || improvedPoints[0] || normalizeDisplayText(toSimplePolicySummary(improvedText));

    return {
      original: normalizeDisplayText(sourceOriginal),
      upgrade: normalizeDisplayText(sourceUpgrade),
      benefit: getDynamicBenefitText(sourceUpgrade, metrics),
    };
  });
};

const simplifyCriticalCons = (text: string): string => {
  const lower = normalizeDisplayText(text).toLowerCase();

  if (lower.includes("inflation")) return "Prices can rise and hurt poor families first.";
  if (lower.includes("employment") || lower.includes("job")) return "Jobs can fall in the affected sector.";
  if (lower.includes("small business") || lower.includes("msme") || lower.includes("business"))
    return "Small businesses can face higher costs and pressure.";
  if (lower.includes("farmer") || lower.includes("agricultur") || lower.includes("rural"))
    return "Farmers may still lose money if support is not targeted well.";
  if (lower.includes("inequality") || lower.includes("poor") || lower.includes("income"))
    return "Poor households may gain less than expected.";
  if (lower.includes("delay") || lower.includes("implementation"))
    return "Slow rollout can block real benefits.";
  if (lower.includes("leakage") || lower.includes("corruption") || lower.includes("middleman"))
    return "Money can leak before reaching the real beneficiary.";
  if (lower.includes("risk") || lower.includes("burden") || lower.includes("cost"))
    return "The policy can create extra cost without enough gain.";
  return "The policy is too weak and may not deliver real results.";
};

const getOriginalCons = (metrics: PolicyMetrics): string[] => {
  const sources = [
    metrics.economic_impact,
    metrics.social_impact,
    metrics.business_impact,
    metrics.government_impact,
  ]
    .map((text) => sanitizeText(text))
    .join(" ");

  const negativeKeywords = [
    "risk", "burden", "challenge", "cost", "decline", "inflation", "loss",
    "delay", "inequality", "unemployment", "resistance", "protest", "pressure",
  ];

  const extracted = sources
    .split(/(?<=[.!?])\s+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 25)
    .filter((line) => countStemMatches(line, negativeKeywords) > 0);

  const unique = Array.from(new Set(extracted.map(simplifyCriticalCons))).slice(0, 5);
  if (unique.length > 0) return unique;

  const fallback: string[] = [];
  if (metrics.inflation_impact > 0) fallback.push("Prices can rise and hurt poor families first.");
  if (metrics.employment_change < 0.5) fallback.push("Jobs can fall or stay flat in the affected sector.");
  if (metrics.sentiment_score < 60) fallback.push("People may not trust the policy if benefits are unclear.");
  if (metrics.gdp_growth < 1) fallback.push("The policy is too weak to create strong growth.");

  return fallback.length > 0 ? fallback : ["The policy is too weak and may not deliver real results."];
};

const renderInnovationText = (text: string): string => {
  return normalizeDisplayText(text || "No specific upgrade provided.");
};

const AnimatedValue = ({ target, suffix = "", decimals = 1 }: { target: number; suffix?: string; decimals?: number }) => {
  const [val, setVal] = useState(0);
  useEffect(() => {
    let start = 0;
    const step = target / 24;
    const interval = setInterval(() => {
      start += step;
      if ((step > 0 && start >= target) || (step < 0 && start <= target) || step === 0) {
        setVal(target);
        clearInterval(interval);
      } else {
        setVal(start);
      }
    }, 20);
    return () => clearInterval(interval);
  }, [target]);
  return <>{val.toFixed(decimals)}{suffix}</>;
};

const ComparePage = () => {
  const [data, setData] = useState<ComparisonData | null>(null);
  const [loading, setLoading] = useState(true);
  const [groqError, setGroqError] = useState<string | null>(null);
  const [sectionDiffLoading, setSectionDiffLoading] = useState(false);
  const [sectionDiff, setSectionDiff] = useState<{ original: FrontendCardsPayload; improved: FrontendCardsPayload } | null>(null);
  const { toast } = useToast();

  useEffect(() => {
    const fetchAndCompare = async () => {
      try {
        setLoading(true);

        const cachedData = localStorage.getItem("policyCompareData");
        const cachedSourceText = localStorage.getItem("policyCompareSourceText") || "";
        const needsRefresh = localStorage.getItem("policyCompareNeedsRefresh") === "true";
        const latestPolicyText = localStorage.getItem("policyLatestPolicyText") || "";

        if (cachedData && !needsRefresh && cachedSourceText && cachedSourceText === latestPolicyText) {
          const parsed = JSON.parse(cachedData) as ComparisonData;
          setData(parsed);
          if (parsed.groq_error) setGroqError(parsed.groq_error);
          setLoading(false);
          return;
        }

        const historyPromise = getHistory();
        const timeoutPromise = new Promise((_, reject) =>
          setTimeout(() => reject(new Error("Request timeout")), 30000)
        );

        const history = (await Promise.race([historyPromise, timeoutPromise])) as Array<Record<string, unknown>>;

        if (!history || history.length === 0) {
          toast({
            variant: "destructive",
            title: "No policies found",
            description: "Please run a simulation first to compare policies.",
          });
          setLoading(false);
          return;
        }

        const indiaHistory = history.filter((item) => item.region === "India" || !item.region);

        if (indiaHistory.length === 0) {
          toast({
            variant: "destructive",
            title: "No India policies found",
            description: "All policies in history are for other regions.",
          });
          setLoading(false);
          return;
        }

        let lastPolicy = null;
        let policyText = "";

        for (let i = 0; i < indiaHistory.length; i++) {
          const item = indiaHistory[i];
          const text = String(item.policy_text || item.text || item.policy || "");
          if (text && text.trim().length > 0) {
            lastPolicy = item;
            policyText = text;
            break;
          }
        }

        if (!lastPolicy || !policyText.trim()) {
          toast({
            variant: "destructive",
            title: "Invalid policy",
            description: `Could not extract policy text. Checked ${indiaHistory.length} items.`,
          });
          setLoading(false);
          return;
        }

        const comparisonData = await improvePolicy(policyText, { timeoutMs: 420000 });
        setData(comparisonData);

        try {
          setSectionDiffLoading(true);
          const [originalSim, improvedSim] = await Promise.all([
            simulatePolicy({ text: policyText, region: "India" }),
            simulatePolicy({ text: comparisonData.improved_policy || policyText, region: "India" }),
          ]);
          setSectionDiff({
            original: (originalSim.frontend_cards || {}) as FrontendCardsPayload,
            improved: (improvedSim.frontend_cards || {}) as FrontendCardsPayload,
          });
        } catch (sectionErr) {
          console.error("Failed to fetch section diff data:", sectionErr);
        } finally {
          setSectionDiffLoading(false);
        }

        localStorage.setItem("policyCompareData", JSON.stringify(comparisonData));
        localStorage.setItem("policyCompareSourceText", policyText);
        localStorage.setItem("policyLatestPolicyText", policyText);
        localStorage.setItem("policyCompareNeedsRefresh", "false");

        if (comparisonData.groq_error) {
          setGroqError(comparisonData.groq_error);
          toast({
            variant: "destructive",
            title: "Groq API fallback",
            description: "Showing heuristic improvements due to Groq API limits or error.",
          });
        }
      } catch (error) {
        let errorMessage = "Failed to load comparison";
        if (error instanceof Error) {
          if (error.message.includes("timeout")) {
            errorMessage = "Comparison is taking too long. Retry shortly or simplify policy text.";
          } else if (error.message.includes("ERR_CONNECTION_REFUSED")) {
            errorMessage = "Backend server is not responding on http://localhost:5001.";
          } else {
            errorMessage = error.message;
          }
        }
        toast({
          variant: "destructive",
          title: "Error",
          description: errorMessage,
        });
      } finally {
        setLoading(false);
      }
    };

    const timer = setTimeout(fetchAndCompare, 300);
    return () => clearTimeout(timer);
  }, [toast]);

  const renderPolicyCard = (
    policy: string,
    metrics: PolicyMetrics,
    label: string,
    isRecommended: boolean
  ) => {
    const disruption = getDisruptionRiskAssessment(policy, metrics);

    return (
      <div
        className={`card-elevated p-6 flex flex-col justify-between ${
          isRecommended ? "border-success/45" : ""
        }`}
      >
        <div>
          <div className="mb-4 flex items-start justify-between gap-3 border-b border-border pb-4">
            <div>
              <p className="section-eyebrow">
                {isRecommended ? "Revised Proposal" : "Baseline Proposal"}
              </p>
              <h3 className="mt-1 text-lg font-semibold tracking-tight text-foreground">{label}</h3>
            </div>
            {isRecommended ? (
              <span className="status-badge-positive shrink-0">
                <Award className="h-3 w-3" />
                Recommended
              </span>
            ) : disruption.riskLevel !== "low" ? (
              <span className="status-badge-negative shrink-0">
                <AlertTriangle className="h-3 w-3" />
                {disruption.riskLevel} risk
              </span>
            ) : (
              <span className="status-badge-neutral shrink-0">Baseline</span>
            )}
          </div>

          <div className="mb-6">
            {isRecommended ? (
              <div className="divide-y divide-border/70">
                {(data?.innovation_blocks && data.innovation_blocks.length > 0
                  ? data.innovation_blocks.filter(
                      (b): b is NonNullable<typeof b> =>
                        Boolean(b) &&
                        typeof b === "object" &&
                        Boolean(b.original || b.upgrade || b.why_it_wins || b.benefit)
                    )
                  : getInnovationBlocks(data?.original_policy || "", policy, metrics)
                ).map((block, idx) => {
                  const originalText = typeof block?.original === "string" ? block.original : "";
                  const upgradeText = typeof block?.upgrade === "string" ? block.upgrade : "";
                  const impactText =
                    typeof block?.why_it_wins === "string" && block.why_it_wins.trim()
                      ? block.why_it_wins
                      : typeof block?.benefit === "string"
                        ? block.benefit
                        : "";

                  return (
                    <div
                      key={`${idx}-${originalText.slice(0, 20)}`}
                      className="py-3.5 first:pt-0 last:pb-0 space-y-1.5 text-xs"
                    >
                      <p className="text-muted-foreground leading-relaxed">
                        <span className="font-semibold text-foreground">Issue:</span>{" "}
                        {renderInnovationText(originalText || "Not specified")}
                      </p>
                      <p className="text-foreground leading-relaxed border-l-2 border-success pl-3">
                        <span className="font-semibold">Fix:</span>{" "}
                        {renderInnovationText(upgradeText || "Not specified")}
                      </p>
                      <p className="text-accent leading-relaxed pl-3.5">
                        <span className="font-semibold">Impact:</span>{" "}
                        {renderInnovationText(impactText || "Not specified")}
                      </p>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground leading-relaxed">
                  {normalizeDisplayText(toSimplePolicySummary(policy))}
                </p>
                {disruption.riskLevel !== "low" && (
                  <div className="rounded-md border border-destructive/30 bg-danger-subtle p-3.5">
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                      <div className="text-xs space-y-1">
                        <p className="font-semibold text-destructive">Disruption Risk Alert</p>
                        {disruption.reasons.map((reason, idx) => (
                          <p key={idx} className="text-foreground/85 leading-relaxed">
                            {reason}
                          </p>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="space-y-4 border-t border-border pt-5">
          {[
            { label: "GDP Growth", value: metrics.gdp_growth, suffix: "%" },
            { label: "Employment Change", value: metrics.employment_change, suffix: "%" },
            { label: "Inflation Impact", value: metrics.inflation_impact, suffix: "%" },
            { label: "Public Sentiment", value: metrics.sentiment_score, suffix: "%" },
          ].map((item) => (
            <div key={item.label}>
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <span className="text-muted-foreground font-medium">{item.label}</span>
                <span
                  className={`metric-value text-sm font-semibold ${
                    item.value >= 0 ? "text-success" : "text-destructive"
                  }`}
                >
                  <AnimatedValue target={item.value} suffix={item.suffix} decimals={1} />
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-sm bg-secondary">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${Math.min(100, Math.abs(item.value) * 10 + 15)}%` }}
                  transition={{ duration: 0.5, ease: "easeOut" }}
                  className={`h-full ${item.value >= 0 ? "bg-success" : "bg-destructive"}`}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  };

  if (loading) {
    return (
      <div className="container mx-auto flex min-h-[60vh] max-w-6xl items-center justify-center px-4 py-20">
        <div className="flex flex-col items-center gap-3 text-center">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          <p className="text-sm font-medium text-foreground">Generating policy comparison</p>
          <p className="text-xs text-muted-foreground">Evaluating baseline and revised scenarios...</p>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="container mx-auto max-w-6xl px-4 py-20 sm:px-6">
        <div className="rounded-lg border border-dashed border-border bg-card px-6 py-16 text-center">
          <h1 className="text-xl font-semibold text-foreground">No policy available to compare</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Run a policy simulation first, then return here to inspect baseline vs. improved outcomes.
          </p>
          <Link to="/simulate-policy" className="premium-button-primary mt-6 text-xs">
            Open simulator
          </Link>
        </div>
      </div>
    );
  }

  const improvedPolicyPoints =
    data.improved_policy_points && data.improved_policy_points.length > 0
      ? data.improved_policy_points.map((p) => normalizeDisplayText(p)).filter((p) => p.length > 10)
      : toPolicyPoints(data.improved_policy);
  const originalPolicyCons =
    data.original_policy_cons && data.original_policy_cons.length > 0
      ? data.original_policy_cons.map((c) => normalizeDisplayText(c)).filter((c) => c.length > 10)
      : getOriginalCons(data.original_metrics);
  const originalPolicyDisruption = getDisruptionRiskAssessment(data.original_policy, data.original_metrics);
  const hideImprovedPolicy = originalPolicyDisruption.riskLevel !== "low";

  const improvementChartData = [
    { name: "GDP", value: Number(data.improvements.gdp_improvement.toFixed(2)) },
    { name: "Employment", value: Number(data.improvements.employment_improvement.toFixed(2)) },
    { name: "Sentiment", value: Number(data.improvements.sentiment_improvement.toFixed(2)) },
    { name: "Inflation Stability", value: Number((-data.improvements.inflation_improvement).toFixed(2)) },
  ];

  const dynamicComparisonData = [
    {
      stage: "Original",
      gdp: Number(data.original_metrics.gdp_growth.toFixed(2)),
      employment: Number(data.original_metrics.employment_change.toFixed(2)),
      sentiment: Number(data.original_metrics.sentiment_score.toFixed(2)),
    },
    {
      stage: "Improved",
      gdp: Number(data.improved_metrics.gdp_growth.toFixed(2)),
      employment: Number(data.improved_metrics.employment_change.toFixed(2)),
      sentiment: Number(data.improved_metrics.sentiment_score.toFixed(2)),
    },
  ];

  const sectionKeys: Array<keyof FrontendCardsPayload> = [
    "policy_summary",
    "affected_groups",
    "economic_impact",
    "timeline",
    "global_impact",
    "protest_risk",
    "improvements",
  ];

  const sectionTitle = (key: keyof FrontendCardsPayload) => {
    return key.replace(/_/g, " ").replace(/\b\w/g, (m) => m.toUpperCase());
  };

  const hasChanged = (a: unknown, b: unknown) => {
    return JSON.stringify(a || {}) !== JSON.stringify(b || {});
  };

  return (
    <div className="container mx-auto max-w-6xl px-4 py-12 sm:px-6 md:py-16 space-y-8">
      {/* Header */}
      <div className="border-b border-border pb-6">
        <p className="section-eyebrow">Side-by-Side Analysis</p>
        <h1 className="mt-1.5 text-3xl font-semibold tracking-tight text-foreground">
          Policy Comparison
        </h1>
        <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">
          Baseline policy versus AI-revised framework across macroeconomic, labor, inflation, and sentiment indicators.
        </p>
      </div>

      {/* API Error Warning */}
      {groqError && (
        <div className="rounded-lg border border-warning/40 bg-warning-subtle p-4 flex items-start gap-3">
          <AlertCircle className="h-4 w-4 text-warning shrink-0 mt-0.5" />
          <div className="flex-1 text-xs">
            <p className="font-semibold text-warning">Groq API Fallback Active</p>
            <p className="mt-0.5 text-foreground/85">
              Groq revision used a heuristic fallback due to API limits or errors. Verify recommendations before adopting.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setGroqError(null)}
            aria-label="Dismiss fallback banner"
            title="Dismiss banner"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-warning/80 transition-colors hover:bg-warning/15 hover:text-warning"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Side-by-side cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {renderPolicyCard(data.original_policy, data.original_metrics, "Original Policy", false)}
        {hideImprovedPolicy ? (
          <div className="rounded-lg border border-destructive/40 bg-danger-subtle p-6">
            <p className="section-eyebrow text-destructive mb-2">Improved Policy Withheld</p>
            <h3 className="text-lg font-semibold text-foreground mb-2">Conflict Risk Detected</h3>
            <p className="text-sm text-muted-foreground leading-relaxed mb-4">
              This policy may trigger social conflict or unrest. Automated improvement suggestions are intentionally withheld for safety.
            </p>
            <ul className="space-y-1.5 text-xs text-foreground">
              {originalPolicyDisruption.reasons.slice(0, 3).map((reason, idx) => (
                <li key={idx}>
                  <span className="metric-value font-semibold text-destructive mr-1.5">{idx + 1}.</span>
                  {reason}
                </li>
              ))}
            </ul>
          </div>
        ) : (
          renderPolicyCard(
            data.improved_policy,
            data.improved_metrics,
            data.improved_policy_name || "Improved Policy",
            true
          )
        )}
      </div>

      {/* Key Takeaways */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {!hideImprovedPolicy && (
          <div className="card-elevated p-6 border-t-2 border-t-success">
            <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.06em] text-success mb-4">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Key Revisions
            </p>
            <ol className="divide-y divide-border/60 text-sm text-foreground leading-relaxed">
              {improvedPolicyPoints.map((point, index) => (
                <li key={`${index}-${String(point || "").slice(0, 20)}`} className="flex gap-3 py-2.5 first:pt-0 last:pb-0">
                  <span className="metric-value text-xs font-semibold text-success mt-0.5 shrink-0">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span>{point}</span>
                </li>
              ))}
            </ol>
          </div>
        )}

        <div className={`card-elevated p-6 border-t-2 border-t-destructive ${hideImprovedPolicy ? "md:col-span-2" : ""}`}>
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.06em] text-destructive mb-4">
            <AlertTriangle className="h-3.5 w-3.5" />
            Baseline Drawbacks
          </p>
          <ol className="divide-y divide-border/60 text-sm text-foreground leading-relaxed">
            {originalPolicyCons.map((item, index) => (
              <li key={`${index}-${String(item || "").slice(0, 20)}`} className="flex gap-3 py-2.5 first:pt-0 last:pb-0">
                <span className="metric-value text-xs font-semibold text-destructive mt-0.5 shrink-0">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <span>{item}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>

      {/* Charts */}
      {!hideImprovedPolicy && (
        <div className="card-elevated p-6">
          <div className="mb-6 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <p className="section-eyebrow">Metric Comparison Charts</p>
            <div className="flex items-center gap-4 text-[11px] text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-sm bg-[hsl(var(--chart-line-gdp))]" />
                GDP
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-sm bg-[hsl(var(--chart-line-employment))]" />
                Employment
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-sm bg-[hsl(var(--chart-line-sentiment))]" />
                Sentiment
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div>
              <p className="mb-3 text-xs font-medium text-muted-foreground">Delta by metric (%)</p>
              <div className="chart-canvas h-[250px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={improvementChartData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--chart-grid))" vertical={false} />
                    <XAxis dataKey="name" stroke="hsl(var(--chart-axis))" fontSize={11} tickLine={false} axisLine={false} />
                    <YAxis stroke="hsl(var(--chart-axis))" fontSize={11} tickLine={false} axisLine={false} />
                    <Tooltip contentStyle={tooltipStyle} formatter={(val) => [`${val}%`, "Change"]} />
                    <Bar dataKey="value" radius={[4, 4, 0, 0]} fill="hsl(var(--chart-bar-positive))" maxBarSize={48} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div>
              <p className="mb-3 text-xs font-medium text-muted-foreground">Original vs improved trajectory</p>
              <div className="chart-canvas h-[250px]">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={dynamicComparisonData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--chart-grid))" vertical={false} />
                    <XAxis dataKey="stage" stroke="hsl(var(--chart-axis))" fontSize={11} tickLine={false} axisLine={false} />
                    <YAxis stroke="hsl(var(--chart-axis))" fontSize={11} tickLine={false} axisLine={false} />
                    <Tooltip contentStyle={tooltipStyle} />
                    <Line type="monotone" dataKey="gdp" stroke="hsl(var(--chart-line-gdp))" strokeWidth={2} dot={{ r: 4 }} name="GDP" />
                    <Line type="monotone" dataKey="employment" stroke="hsl(var(--chart-line-employment))" strokeWidth={2} dot={{ r: 4 }} name="Employment" />
                    <Line type="monotone" dataKey="sentiment" stroke="hsl(var(--chart-line-sentiment))" strokeWidth={2} dot={{ r: 4 }} name="Sentiment" />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 7-Section Diff */}
      <div className="card-elevated p-6">
        <div className="mb-5 flex items-center justify-between gap-2">
          <p className="section-eyebrow">Structured Section Diff</p>
          {sectionDiffLoading && (
            <span className="text-xs text-muted-foreground animate-pulse">Loading diff...</span>
          )}
        </div>

        {!sectionDiff && !sectionDiffLoading && (
          <p className="text-sm text-muted-foreground">Section diff unavailable for this run.</p>
        )}

        {sectionDiff && (
          <div className="space-y-4">
            {sectionKeys.map((key) => {
              const originalSection = sectionDiff.original?.[key] || {};
              const improvedSection = sectionDiff.improved?.[key] || {};
              const changed = hasChanged(originalSection, improvedSection);

              return (
                <div
                  key={key}
                  className={`rounded-md border p-4 ${
                    changed ? "border-success/35 bg-surface-subtle" : "border-border bg-surface-subtle"
                  }`}
                >
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-foreground">{sectionTitle(key)}</p>
                    {changed ? (
                      <span className="status-badge-positive">Changed</span>
                    ) : (
                      <span className="status-badge-neutral">Unchanged</span>
                    )}
                  </div>
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    <div className="rounded border border-border bg-card p-3">
                      <p className="mb-1.5 text-[11px] font-medium text-muted-foreground">Original</p>
                      <pre className="overflow-x-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-muted-foreground">
                        {JSON.stringify(originalSection, null, 2)}
                      </pre>
                    </div>
                    <div className={`rounded border p-3 ${changed ? "border-success/30 bg-success-subtle" : "border-border bg-card"}`}>
                      <p className="mb-1.5 text-[11px] font-medium text-muted-foreground">Improved</p>
                      <pre className="overflow-x-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-foreground">
                        {JSON.stringify(improvedSection, null, 2)}
                      </pre>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Narrative Summary */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="rounded-lg border border-border bg-card p-6">
          <p className="section-eyebrow mb-4">Original Impact Summary</p>
          <div className="space-y-4 text-xs">
            <div>
              <p className="font-semibold text-foreground mb-1">Economic</p>
              <p className="text-muted-foreground leading-relaxed">
                {normalizeDisplayText(data.original_summary || data.original_metrics.economic_impact).slice(0, 220)}
              </p>
            </div>
            <div>
              <p className="font-semibold text-foreground mb-1">Social</p>
              <p className="text-muted-foreground leading-relaxed">
                {normalizeDisplayText(data.original_metrics.social_impact).slice(0, 220)}
              </p>
            </div>
          </div>
        </div>

        {!hideImprovedPolicy && (
          <div className="rounded-lg border border-success/30 bg-card p-6">
            <p className="section-eyebrow text-success mb-4">Improved Impact Summary</p>
            <div className="space-y-4 text-xs">
              <div>
                <p className="font-semibold text-foreground mb-1">Economic</p>
                <p className="text-muted-foreground leading-relaxed">
                  {normalizeDisplayText(data.improved_summary || data.improved_metrics.economic_impact).slice(0, 220)}
                </p>
              </div>
              <div>
                <p className="font-semibold text-foreground mb-1">Social</p>
                <p className="text-muted-foreground leading-relaxed">
                  {normalizeDisplayText(data.improved_metrics.social_impact).slice(0, 220)}
                </p>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default ComparePage;
