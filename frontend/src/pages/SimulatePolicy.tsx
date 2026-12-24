import { useState, useRef, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import ChatMessageList from "@/components/ChatMessageList";
import ChatInput, { type AttachedDocument } from "@/components/ChatInput";
import SimulateResult from "@/components/SimulateResult";
import DinoLoadingGame from "@/components/DinoLoadingGame";
import SimulateErrorBoundary from "@/components/SimulateErrorBoundary";
import {
  extractPolicyDocument,
  simulatePolicyStream,
  SimulationResult,
  type FrontendCardsPayload,
} from "@/lib/api";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { RotateCcw, AlertTriangle, X } from "lucide-react";
import {
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";

const policyTypes = [
  "Tax Reform",
  "Subsidy Program",
  "Trade Policy",
  "Monetary Policy",
  "Environmental Regulation",
];

const normalizeDisplayText = (text: string): string => {
  return (text || "").replace(/_/g, " ").replace(/\s+/g, " ").trim();
};

const toTitleCase = (text: string): string => {
  return normalizeDisplayText(text)
    .split(" ")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
};

const simplifyImpactLabel = (label: string): string => {
  const clean = normalizeDisplayText(label).replace(/:$/, "").toLowerCase();

  if (clean.includes("gdp")) return "Economy effect";
  if (clean.includes("inflation")) return "Price effect";
  if (clean.includes("employment")) return "Jobs effect";
  if (clean.includes("middle class")) return "Middle-class effect";
  if (clean.includes("small business")) return "Small business effect";
  if (clean.includes("business")) return "Business effect";
  if (clean.includes("government")) return "Government effect";
  if (clean.includes("social")) return "Social effect";

  return toTitleCase(clean);
};

const cleanImpactLine = (line: string): string => {
  return normalizeDisplayText(line)
    .replace(/^[\-•→\d.)\s]+/, "")
    .replace(/\s+/g, " ")
    .trim();
};

const splitImpactLines = (text: string): string[] => {
  return (text || "")
    .split(/\n+/)
    .map(cleanImpactLine)
    .filter((line) => line.length > 0)
    .slice(0, 4);
};

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
}

const tooltipStyle = {
  background: "hsl(var(--chart-tooltip-bg))",
  border: "1px solid hsl(var(--chart-tooltip-border))",
  borderRadius: "6px",
  color: "hsl(var(--chart-tooltip-text))",
  fontSize: 12,
};

const isStaleErrorMessage = (msg: Message): boolean => {
  if (msg.role !== "assistant") return false;
  const text = (msg.content || "").trim();
  const lower = text.toLowerCase();
  if (msg.id.startsWith("thinking-")) return true;
  return (
    lower.startsWith("error:") ||
    lower.startsWith("❌ error:") ||
    lower.includes("api error:") ||
    lower.includes("backend connection failed") ||
    lower.includes("failed to connect to backend") ||
    lower.includes("failed to simulate policy") ||
    lower.includes("server error:") ||
    lower.includes("backend returned invalid") ||
    lower.includes("backend returned an invalid") ||
    lower.includes("invalid json response") ||
    lower.includes("analyzing policy across simulation agents") ||
    lower.includes("analyzing policy with ai agents")
  );
};

export const SimulatePolicyPage = () => {
  const [policyType, setPolicyType] = useState(policyTypes[0]);
  const [value, setValue] = useState(50);
  const [region, setRegion] = useState("India");
  const [duration, setDuration] = useState(12);
  const [loading, setLoading] = useState(false);
  const [streamProgress, setStreamProgress] = useState(0);
  const [streamLabel, setStreamLabel] = useState("");
  const [streamElapsedSec, setStreamElapsedSec] = useState(0);
  const [streamReadySections, setStreamReadySections] = useState<string[] | undefined>(undefined);
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [attachedDoc, setAttachedDoc] = useState<(AttachedDocument & { text: string }) | null>(null);
  const [showResults, setShowResults] = useState(false);
  const [, setShowIndiaWarning] = useState(false);
  const [hasControversialPolicy, setHasControversialPolicy] = useState(false);
  const [dismissedResultAlert, setDismissedResultAlert] = useState(false);
  const [emergencyAlertActive, setEmergencyAlertActive] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);

  const resultsRef = useRef<HTMLDivElement>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const sirenOscRef = useRef<OscillatorNode | null>(null);
  const sirenLfoRef = useRef<OscillatorNode | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const [apiResults, setApiResults] = useState<SimulationResult | null>(null);
  const { toast } = useToast();

  const stopEmergencyAlarm = () => {
    try {
      sirenLfoRef.current?.stop();
      sirenOscRef.current?.stop();
    } catch {
      // Ignore stop errors from already-stopped oscillators.
    }

    try {
      sirenLfoRef.current?.disconnect();
      sirenOscRef.current?.disconnect();
      gainNodeRef.current?.disconnect();
    } catch {
      // Ignore disconnect errors during teardown.
    }

    sirenLfoRef.current = null;
    sirenOscRef.current = null;
    gainNodeRef.current = null;
  };

  const startEmergencyAlarm = async () => {
    try {
      if (!audioContextRef.current) {
        const AudioCtx =
          window.AudioContext ||
          (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        audioContextRef.current = new AudioCtx();
      }

      const audioContext = audioContextRef.current;
      if (audioContext.state === "suspended") {
        await audioContext.resume();
      }

      stopEmergencyAlarm();

      const sirenOsc = audioContext.createOscillator();
      const sirenLfo = audioContext.createOscillator();
      const sirenGain = audioContext.createGain();

      sirenOsc.type = "sawtooth";
      sirenOsc.frequency.value = 760;

      sirenLfo.type = "sine";
      sirenLfo.frequency.value = 1.75;

      sirenGain.gain.value = 0.07;

      sirenLfo.connect(sirenOsc.frequency);
      sirenOsc.connect(sirenGain);
      sirenGain.connect(audioContext.destination);

      sirenOsc.start();
      sirenLfo.start();

      sirenOscRef.current = sirenOsc;
      sirenLfoRef.current = sirenLfo;
      gainNodeRef.current = sirenGain;
    } catch (error) {
      console.error("Unable to start emergency alarm:", error);
    }
  };

  useEffect(() => {
    const savedMessages = localStorage.getItem("policySimulationChat");
    const savedResults = localStorage.getItem("policySimulationResults");
    const savedShowResults = localStorage.getItem("policySimulationShowResults");

    const defaultMsg: Message = {
      id: "initial-ai",
      role: "assistant",
      content:
        "Hello. Describe an Indian policy proposal, target region, and timeframe, and I will model its economic, social, business, and governance impacts.",
    };

    if (savedMessages) {
      try {
        const parsed = JSON.parse(savedMessages);
        const cleaned = Array.isArray(parsed)
          ? parsed.filter((m: Message) => !isStaleErrorMessage(m))
          : [];
        setMessages(cleaned.length > 0 ? cleaned : [defaultMsg]);
      } catch {
        setMessages([defaultMsg]);
      }
    } else {
      setMessages([defaultMsg]);
    }

    if (savedResults) {
      try {
        setApiResults(JSON.parse(savedResults));
      } catch {
        // Ignore parse errors.
      }
    }

    if (savedShowResults) {
      try {
        setShowResults(JSON.parse(savedShowResults));
      } catch {
        // Ignore parse errors.
      }
    }

    // Clear any stale high-risk banner saved from a previous session
    localStorage.removeItem("policySimulationControversial");
    setHasControversialPolicy(false);
  }, []);

  useEffect(() => {
    const cleanToSave = messages.filter((m) => !isStaleErrorMessage(m));
    localStorage.setItem("policySimulationChat", JSON.stringify(cleanToSave));
  }, [messages]);

  useEffect(() => {
    if (apiResults) {
      localStorage.setItem("policySimulationResults", JSON.stringify(apiResults));
    }
  }, [apiResults]);

  useEffect(() => {
    localStorage.setItem("policySimulationShowResults", JSON.stringify(showResults));
  }, [showResults]);

  useEffect(() => {
    if (!hasControversialPolicy) {
      localStorage.removeItem("policySimulationControversial");
    }
  }, [hasControversialPolicy]);

  useEffect(() => {
    return () => {
      stopEmergencyAlarm();
      if (audioContextRef.current && audioContextRef.current.state !== "closed") {
        audioContextRef.current.close().catch(() => {
          // Ignore close errors during unmount.
        });
      }
      audioContextRef.current = null;
    };
  }, []);

  const handleNewChat = () => {
    localStorage.removeItem("policySimulationChat");
    localStorage.removeItem("policySimulationResults");
    localStorage.removeItem("policySimulationShowResults");
    localStorage.removeItem("policySimulationControversial");
    localStorage.removeItem("policyCompareData");
    localStorage.removeItem("policyCompareSourceText");
    localStorage.setItem("policyCompareNeedsRefresh", "true");
    setMessages([
      {
        id: "initial-ai",
        role: "assistant",
        content:
          "Hello. Describe an Indian policy proposal, target region, and timeframe, and I will model its economic, social, business, and governance impacts.",
      },
    ]);
    setShowResults(false);
    setApiResults(null);
    setStreamReadySections(undefined);
    setStreamProgress(0);
    setStreamLabel("");
    setStreamElapsedSec(0);
    setAttachedDoc(null);
    setHasControversialPolicy(false);
    setDismissedResultAlert(false);
    setEmergencyAlertActive(false);
    stopEmergencyAlarm();
  };

  const handleEmergencyConfirmation = () => {
    setEmergencyAlertActive(false);
    stopEmergencyAlarm();
  };

  const handleDocumentUpload = async (file: File) => {
    setUploadingDoc(true);
    try {
      const extracted = await extractPolicyDocument(file);
      setAttachedDoc({
        filename: extracted.filename,
        extension: extracted.extension,
        charCount: extracted.char_count,
        pageCount: extracted.page_count,
        truncated: extracted.truncated,
        text: extracted.text,
      });
      toast({
        title: "Document attached",
        description: `Extracted ${(extracted.char_count / 1000).toFixed(1)}k chars from ${extracted.filename}. Press Send to simulate.`,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Failed to read document.";
      toast({
        variant: "destructive",
        title: "Upload failed",
        description: msg,
      });
    } finally {
      setUploadingDoc(false);
    }
  };

  const handleSendMessage = async (content: string) => {
    const docSnapshot = attachedDoc;
    const trimmed = content.trim();
    if (!trimmed && !docSnapshot) return;

    // Limit raw text sent to the LLM prompt while keeping user message concise
    const docExcerpt = docSnapshot ? docSnapshot.text.slice(0, 12000) : "";
    const policyPrompt = docSnapshot
      ? trimmed
        ? `${trimmed}\n\n[Uploaded Document: ${docSnapshot.filename}]\n${docExcerpt}`
        : `[Uploaded Document: ${docSnapshot.filename}]\n${docExcerpt}`
      : trimmed;

    const displayMessage = docSnapshot
      ? trimmed
        ? `Attached: ${docSnapshot.filename}\n\n${trimmed}`
        : `Simulate uploaded policy document: ${docSnapshot.filename}`
      : trimmed;

    setAttachedDoc(null);
    setShowResults(false);
    setDismissedResultAlert(false);
    setApiResults(null);
    setStreamReadySections([]);
    setStreamProgress(5);
    setStreamLabel("Starting simulation...");
    setStreamElapsedSec(0);
    setLoading(true);

    const userMsg: Message = { id: Date.now().toString(), role: "user", content: displayMessage };
    setMessages((prev) => [...prev, userMsg]);

    const thinkingMsg: Message = {
      id: `thinking-${Date.now()}`,
      role: "assistant",
      content: "Analyzing policy across simulation agents...",
    };
    setMessages((prev) => [...prev, thinkingMsg]);

    const nonIndiaKeywords = [
      "usa", "america", "us", "united states", "american",
      "europe", "european", "uk", "united kingdom", "british",
      "china", "chinese", "japan", "japanese", "south korea", "korean",
      "africa", "african", "australia", "australian", "canada", "canadian",
      "brazil", "mexican", "mexico", "russia", "middle east", "arab",
      "singapore", "thailand", "vietnam", "malaysia",
    ];

    const lower = policyPrompt.toLowerCase();
    const isNonIndiaPolicy = !docSnapshot && nonIndiaKeywords.some((keyword) => lower.includes(keyword));

    if (isNonIndiaPolicy) {
      setLoading(false);
      setShowIndiaWarning(true);

      const warningMsg: Message = {
        id: (Date.now() + 1).toString(),
        role: "assistant",
        content:
          "PolicyAgentX is calibrated specifically for Indian policies. The proposal mentioned appears to target another country. Please submit an Indian policy for analysis.",
      };
      setMessages((prev) => prev.filter((m) => !m.id.startsWith("thinking-")).concat([warningMsg]));

      setTimeout(() => setShowIndiaWarning(false), 5000);
      return;
    }

    let extractedType = policyType;
    if (lower.includes("tax")) extractedType = "Tax Reform";
    else if (lower.includes("subsidy")) extractedType = "Subsidy Program";
    else if (lower.includes("trade")) extractedType = "Trade Policy";
    else if (lower.includes("monetary")) extractedType = "Monetary Policy";
    else if (lower.includes("environ")) extractedType = "Environmental Regulation";

    let extractedRegion = region;
    if (lower.includes("india") || lower.includes("karnataka") || lower.includes("asia")) extractedRegion = "Asia Pacific";
    else if (lower.includes("america") || lower.includes("usa")) extractedRegion = "North America";
    else if (lower.includes("europe") || lower.includes("uk")) extractedRegion = "Europe";
    else if (lower.includes("africa")) extractedRegion = "Africa";
    else if (lower.includes("middle east")) extractedRegion = "Middle East";
    else if (lower.includes("south america")) extractedRegion = "South America";

    let extractedValue = value;
    const valMatch = lower.match(/(\d+)%/);
    if (valMatch) extractedValue = parseInt(valMatch[1]);

    let extractedDuration = duration;
    const durMatch = lower.match(/(\d+)\s+month/);
    if (durMatch) extractedDuration = parseInt(durMatch[1]);

    setPolicyType(extractedType);
    setValue(extractedValue);
    setRegion(extractedRegion);
    setDuration(extractedDuration);

    try {
      let partialResult: SimulationResult = {
        policy_text: policyPrompt,
        region: extractedRegion,
        frontend_cards: {},
      };
      const readySet = new Set<string>();

      const finalResult = await simulatePolicyStream(
        { text: policyPrompt, region: extractedRegion },
        (event) => {
          if (typeof event.progress === "number") {
            setStreamProgress(event.progress);
          }
          if (typeof event.elapsed_ms === "number") {
            setStreamElapsedSec(event.elapsed_ms / 1000);
          }

          if (event.type === "status") {
            if (event.label) setStreamLabel(event.label);
            return;
          }

          if (event.type === "rag") {
            partialResult = {
              ...partialResult,
              rag_context: String(event.rag_context || ""),
              historical_protest_cases: Array.isArray(event.historical_protest_cases)
                ? (event.historical_protest_cases as string[])
                : [],
            };
            setApiResults({ ...partialResult });
            return;
          }

          if (event.type === "risk") {
            const riskObj = event.risk as Record<string, unknown> | undefined;
            const isAlertNow = Boolean(event.is_alert);
            const prCard = event.section_data as FrontendCardsPayload["protest_risk"] | undefined;
            const mergedCards: FrontendCardsPayload = {
              ...(partialResult.frontend_cards || {}),
              ...(prCard ? { protest_risk: prCard } : {}),
            };
            partialResult = {
              ...partialResult,
              frontend_cards: mergedCards,
              protest_risk_section: prCard,
              protest_risk_score: Number(event.protest_risk_score || 0),
              conflict_alert: isAlertNow,
              conflict_risk_level: String(event.conflict_risk_level || "low"),
              conflict_alert_message: String(event.conflict_alert_message || ""),
              protest_risk: String(event.protest_risk || "LOW"),
              ...(riskObj ? { risk: riskObj } : {}),
              is_alert: isAlertNow,
            } as SimulationResult;

            readySet.add("protest_risk");
            setStreamReadySections(Array.from(readySet));
            setApiResults({ ...partialResult });
            setShowResults(true);

            setHasControversialPolicy(isAlertNow);
            if (isAlertNow) {
              setEmergencyAlertActive(true);
              startEmergencyAlarm();
              const alertMsg: Message = {
                id: `conflict-${Date.now()}`,
                role: "assistant",
                content: `CONFLICT ALERT: ${String(event.conflict_alert_message || "RAG analysis indicates this policy may create conflict among people.")}`,
              };
              setMessages((prev) => prev.filter((m) => !m.id.startsWith("thinking-")).concat([alertMsg]));
            } else {
              setEmergencyAlertActive(false);
              stopEmergencyAlarm();
            }
            return;
          }

          if (event.type === "domain" && event.field) {
            partialResult = {
              ...partialResult,
              [event.field]: String(event.text || ""),
            };
            setApiResults({ ...partialResult });
            setShowResults(true);
            return;
          }

          if (event.type === "recommendation") {
            partialResult = {
              ...partialResult,
              explanation: String(event.explanation || ""),
              recommendation: String(event.recommendation || ""),
            };
            setApiResults({ ...partialResult });
            return;
          }

          if (event.type === "section" && event.section_key && event.section_data) {
            const key = event.section_key;
            partialResult = {
              ...partialResult,
              frontend_cards: {
                ...(partialResult.frontend_cards || {}),
                [key]: event.section_data,
              },
            };
            readySet.add(key);
            setStreamReadySections(Array.from(readySet));
            setApiResults({ ...partialResult });
            setShowResults(true);
            return;
          }

          if (event.type === "complete" && event.result) {
            partialResult = event.result;
            setApiResults(event.result);
            setShowResults(true);
            setStreamReadySections(undefined);
            if (event.result.policy_text) {
              localStorage.setItem("policyLatestPolicyText", event.result.policy_text);
            }
          }
        }
      );

      if (finalResult) {
        setApiResults(finalResult);
      }

      setLoading(false);
      setStreamProgress(100);
      setStreamLabel("Analysis complete");
      const aiMsg: Message = {
        id: (Date.now() + 1).toString(),
        role: "assistant",
        content: `Analysis complete — streamed ${extractedType} impact for ${extractedRegion} section by section.`,
      };
      setMessages((prev) => prev.filter((m) => !m.id.startsWith("thinking-")).concat([aiMsg]));
    } catch (error) {
      setLoading(false);
      setStreamReadySections(undefined);

      let errorMessage = "Failed to simulate policy. Please try again.";

      if (error instanceof Error) {
        if (error.message.includes("PolicyAgentX is specifically designed for Indian")) {
          errorMessage = error.message;
        } else if (
          error.message.toLowerCase().includes("fetch") ||
          error.message.toLowerCase().includes("connect to backend")
        ) {
          errorMessage = "Backend connection failed. Ensure the API server is running on http://localhost:5001.";
        } else if (error.message.includes("JSON")) {
          errorMessage = "Backend returned an invalid response. Check server logs.";
        } else if (error.message.includes("HTTP Error")) {
          errorMessage = `Server error: ${error.message}`;
        } else {
          errorMessage = error.message;
        }
      }

      console.error("Policy simulation error:", errorMessage);

      toast({
        variant: "destructive",
        title: "Simulation failed",
        description: errorMessage,
      });

      const errorMsg: Message = {
        id: (Date.now() + 1).toString(),
        role: "assistant",
        content: `Error: ${errorMessage}`,
      };
      setMessages((prev) => prev.filter((m) => !m.id.startsWith("thinking-")).concat([errorMsg]));
    }
  };

  const parseNumericMidpoint = (val?: string): number => {
    const text = (val || "").toString();
    const nums = text.match(/[-+]?\d+(?:\.\d+)?/g) || [];
    if (nums.length === 0) return 0;
    if (nums.length === 1) return Number(nums[0]) || 0;
    const a = Number(nums[0]);
    const b = Number(nums[1]);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
    return (a + b) / 2;
  };

  const parseIndiaCount = (val?: string): number => {
    const text = (val || "").toLowerCase();
    const nums = text.match(/\d+(?:\.\d+)?/g) || [];
    if (nums.length === 0) return 0;
    const first = Number(nums[0]);
    const second = nums.length > 1 ? Number(nums[1]) : first;
    const mid = (first + second) / 2;
    if (text.includes("crore")) return mid * 10_000_000;
    if (text.includes("lakh")) return mid * 100_000;
    return mid;
  };

  const parseMoneyToCrores = (val?: string): number => {
    const text = (val || "").toLowerCase();
    const nums = text.match(/\d+(?:\.\d+)?/g) || [];
    if (nums.length === 0) return 0;
    const first = Number(nums[0]);
    const second = nums.length > 1 ? Number(nums[1]) : first;
    const mid = (first + second) / 2;
    if (text.includes("crore")) return mid;
    if (text.includes("lakh")) return mid / 100;
    if (text.includes("rupee") || text.includes("rs") || text.includes("inr")) return mid / 10_000_000;
    return mid;
  };

  const clampScore = (n: number): number => Math.max(0, Math.min(100, Math.round(n)));

  const derivePolicyScores = () => {
    const cards = apiResults?.frontend_cards;
    if (!cards) {
      return { economic: 50, social: 50, business: 50, government: 50 };
    }

    const gdp = parseNumericMidpoint(cards.economic_impact?.gdp_impact_percent);
    const revenue = parseNumericMidpoint(cards.economic_impact?.revenue_generated_inr_crores);
    const requiredSpendCrores = parseMoneyToCrores(cards.economic_impact?.required_public_spend_inr);
    const inflation = (cards.economic_impact?.inflation_risk || "medium").toLowerCase();
    const inflationPenalty = inflation.includes("high") ? 18 : inflation.includes("medium") ? 9 : 3;

    const risk = Number(cards.protest_risk?.risk_score_1_to_10 || 5);
    const impacted = parseIndiaCount(cards.policy_summary?.total_people_impacted_india);
    const impactedScale = Math.min(18, Math.log10(Math.max(1, impacted)) * 2.5);

    const econ = clampScore(
      45 +
        gdp * 14 +
        Math.log10(Math.max(1, revenue)) * 6 -
        Math.log10(Math.max(1, requiredSpendCrores)) * 4 -
        inflationPenalty
    );
    const social = clampScore(40 + impactedScale - risk * 4);
    const business = clampScore(42 + Math.log10(Math.max(1, revenue)) * 7 - risk * 2);
    const government = clampScore(65 - risk * 5 - Math.log10(Math.max(1, requiredSpendCrores)) * 2);

    return { economic: econ, social, business, government };
  };

  const getImpactChartData = () => {
    if (!apiResults) return [];
    const score = derivePolicyScores();
    return [
      { name: "Economic", score: score.economic },
      { name: "Social", score: score.social },
      { name: "Business", score: score.business },
      { name: "Government", score: score.government },
    ];
  };

  const getDynamicTrendData = () => {
    if (!apiResults) {
      const months = ["Month 1", "Month 2", "Month 3", "Month 4", "Month 5", "Month 6"];
      return months.map((month, i) => ({
        month,
        inflation: 2.5 - i * 0.2,
        gdp: 3.5 + i * 0.3,
        employment: 95 + i * 0.25,
      }));
    }

    const cards = apiResults.frontend_cards;
    const gdpMid = parseNumericMidpoint(cards?.economic_impact?.gdp_impact_percent);
    const inflationRisk = (cards?.economic_impact?.inflation_risk || "medium").toLowerCase();
    const inflationBase = inflationRisk.includes("high") ? 4.4 : inflationRisk.includes("medium") ? 3.2 : 2.0;
    const timelineSpend = [
      parseMoneyToCrores(cards?.timeline?.year_1?.inr_crore_estimate),
      parseMoneyToCrores(cards?.timeline?.year_2_3?.inr_crore_estimate),
      parseMoneyToCrores(cards?.timeline?.year_5?.inr_crore_estimate),
      parseMoneyToCrores(cards?.timeline?.year_10?.inr_crore_estimate),
    ];
    const avgSpend = timelineSpend.reduce((a, b) => a + b, 0) / Math.max(1, timelineSpend.length);

    const months = ["Month 1", "Month 2", "Month 3", "Month 4", "Month 5", "Month 6"];

    return months.map((month, i) => {
      const t = i / 5;
      return {
        month,
        inflation: Number(
          Math.max(1.0, inflationBase - gdpMid * 0.22 + Math.log10(Math.max(1, avgSpend)) * 0.06 + t * 0.35).toFixed(2)
        ),
        gdp: Number(Math.max(0.5, 2.6 + gdpMid * 0.8 + t * 1.4).toFixed(2)),
        employment: Number((93.5 + gdpMid * 0.75 + t * 1.8).toFixed(2)),
      };
    });
  };

  const getDynamicComparisonData = () => {
    if (!apiResults) return [];
    const score = derivePolicyScores();
    return [
      { name: "Economic", value: score.economic },
      { name: "Social", value: score.social },
      { name: "Business", value: score.business },
      { name: "Government", value: score.government },
    ];
  };

  const quickScoreMap = derivePolicyScores();
  const riskPayload = (apiResults as { risk?: { is_alert?: boolean; reasoning?: string; affected_groups?: string[] } } | null)?.risk;

  return (
    <div className="flex flex-col min-h-[calc(100vh-3.5rem)] w-full bg-background relative">
      {/* Emergency Conflict Modal */}
      <AnimatePresence>
        {emergencyAlertActive && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[220] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          >
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className="w-full max-w-xl rounded-lg border-2 border-destructive bg-card p-6 shadow-2xl"
            >
              <div className="flex items-start gap-3 mb-4">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-destructive/40 bg-danger-subtle text-destructive">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-destructive">
                    High Severity Warning
                  </p>
                  <h2 className="text-xl font-semibold text-foreground">
                    Civil Unrest Risk Detected
                  </h2>
                </div>
              </div>

              <div className="rounded-md border border-destructive/30 bg-danger-subtle p-4 space-y-2">
                <p className="text-sm text-foreground leading-relaxed">
                  The submitted policy content contains high-risk language that may escalate communal conflict or trigger unrest.
                </p>
                <p className="text-xs text-muted-foreground">
                  Explicit acknowledgement is required to silence the alert alarm and continue review.
                </p>
              </div>

              <div className="mt-5 flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between">
                <span className="text-xs font-medium text-destructive">Alarm status: Active</span>
                <Button
                  type="button"
                  onClick={handleEmergencyConfirmation}
                  className="bg-destructive text-destructive-foreground hover:opacity-90 text-xs font-semibold"
                >
                  I acknowledge this conflict risk
                </Button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Controversial Policy Banner */}
      <AnimatePresence>
        {hasControversialPolicy && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="w-full border-b border-destructive/40 bg-danger-subtle px-4 py-3"
          >
            <div className="mx-auto flex max-w-5xl items-start gap-3">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
              <div className="flex-1 text-xs">
                <p className="font-semibold text-destructive">High Risk Alert</p>
                <p className="mt-0.5 text-foreground/85">
                  This policy contains contentious content that could trigger social unrest or communal tension. Review with domain experts.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setHasControversialPolicy(false);
                  localStorage.removeItem("policySimulationControversial");
                }}
                aria-label="Dismiss high risk alert"
                title="Dismiss alert"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-destructive/80 transition-colors hover:bg-destructive/15 hover:text-destructive"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Sub-header toolbar */}
      <div className="border-b border-border bg-surface-subtle">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <h1 className="text-sm font-semibold text-foreground">Policy Simulator</h1>
            <span className="status-badge-neutral">India scope</span>
          </div>
          <Button
            onClick={handleNewChat}
            variant="outline"
            size="sm"
            className="h-8 gap-1.5 text-xs"
            title="Start new simulation"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>New session</span>
          </Button>
        </div>
      </div>

      {/* Scrollable workspace */}
      <div className="flex-1 px-4 sm:px-6">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 pb-48 pt-6 md:pt-8">
          <ChatMessageList messages={messages} loading={loading} />

          <AnimatePresence>
            {loading && (
              <motion.div
                key="stream-progress-bar"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.18 }}
                className="card-elevated px-5 py-4 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-4 text-xs">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="h-2 w-2 shrink-0 rounded-full bg-accent animate-pulse" />
                    <span className="truncate font-medium text-foreground">
                      {streamLabel || "Streaming policy analysis..."}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 metric-value text-[11px] text-muted-foreground">
                    {streamElapsedSec > 0 && <span>{streamElapsedSec.toFixed(1)}s</span>}
                    <span>{streamProgress}%</span>
                  </div>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                  <div
                    className="h-full rounded-full bg-accent transition-all duration-300"
                    style={{ width: `${Math.max(4, Math.min(100, streamProgress))}%` }}
                  />
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <AnimatePresence>
            {loading && !showResults && (
              <motion.div
                key="dino-loading-game"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.2 }}
                className="rounded-lg border border-border bg-card p-5"
              >
                <DinoLoadingGame />
              </motion.div>
            )}
          </AnimatePresence>

          <AnimatePresence>
            {showResults && (
              <motion.div
                ref={resultsRef}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.28, ease: "easeOut" }}
                className="space-y-6 border-t border-border pt-8"
              >
                <div className="flex items-end justify-between gap-4">
                  <div>
                    <p className="section-eyebrow">Simulation Output</p>
                    <h2 className="mt-1 text-xl font-semibold tracking-tight text-foreground">
                      Impact Assessment
                    </h2>
                  </div>
                  <span className="status-badge-neutral">{policyType}</span>
                </div>

                {/* Risk / Conflict Banner */}
                {riskPayload?.is_alert && !dismissedResultAlert && (
                  <div className="rounded-lg border border-destructive/40 bg-danger-subtle p-5 flex gap-3.5 items-start">
                    <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
                    <div className="flex-1 space-y-2">
                      <h3 className="text-sm font-semibold text-destructive">
                        Conflict &amp; Discrimination Alert
                      </h3>
                      <p className="text-xs leading-relaxed text-foreground">
                        {riskPayload.reasoning}
                      </p>
                      {riskPayload.affected_groups && riskPayload.affected_groups.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <span className="text-[11px] font-medium text-muted-foreground mr-1">
                            Affected:
                          </span>
                          {riskPayload.affected_groups.map((group, idx) => (
                            <span key={idx} className="status-badge-negative">
                              {group}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setDismissedResultAlert(true)}
                      aria-label="Dismiss conflict alert"
                      title="Dismiss alert"
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-destructive/80 transition-colors hover:bg-destructive/15 hover:text-destructive"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                )}

                {/* 4-column score strip */}
                {apiResults && (
                  <div className="card-elevated overflow-hidden">
                    <div className="grid grid-cols-2 divide-y divide-border md:grid-cols-4 md:divide-x md:divide-y-0">
                      {[
                        { label: "Economic", score: quickScoreMap.economic, bar: "bg-[hsl(var(--chart-line-gdp))]" },
                        { label: "Social", score: quickScoreMap.social, bar: "bg-[hsl(var(--chart-line-employment))]" },
                        { label: "Business", score: quickScoreMap.business, bar: "bg-[hsl(var(--chart-line-primary))]" },
                        { label: "Government", score: quickScoreMap.government, bar: "bg-[hsl(var(--chart-line-sentiment))]" },
                      ].map((r, idx) => {
                        const rating = r.score >= 65 ? "Favorable" : r.score >= 45 ? "Mixed" : "Weak";
                        const ratingClass =
                          r.score >= 65 ? "text-success" : r.score >= 45 ? "text-warning" : "text-destructive";
                        return (
                          <div
                            key={r.label}
                            className={`p-5 ${idx % 2 === 1 ? "border-l border-border md:border-l-0" : ""}`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-xs font-medium text-muted-foreground">{r.label}</p>
                              <span className={`text-[11px] font-medium ${ratingClass}`}>{rating}</span>
                            </div>
                            <p className="metric-value mt-2 text-3xl font-semibold tracking-tight text-foreground">
                              {r.score}<span className="text-base font-medium text-muted-foreground ml-0.5">%</span>
                            </p>
                            <div className="mt-3.5 h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                              <div
                                className={`h-full rounded-full transition-all duration-500 ${r.bar}`}
                                style={{ width: `${r.score}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Impact Details */}
                {apiResults && (
                  <div className="card-elevated p-6">
                    <div className="mb-5 flex items-center justify-between border-b border-border/70 pb-3.5">
                      <p className="text-[15px] font-semibold tracking-tight text-foreground">Impact Summary Notes</p>
                      <span className="text-[11px] text-muted-foreground">Key domain takeaways</span>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                      {[
                        { label: "Economic & Social", value: `${apiResults.economic_impact || ""}\n${apiResults.social_impact || ""}` },
                        { label: "Business & Government", value: `${apiResults.business_impact || ""}\n${apiResults.government_impact || ""}` },
                      ].map((section, sIdx) => (
                        <div
                          key={section.label}
                          className={`space-y-3.5 ${sIdx === 1 ? "md:border-l md:border-border/70 md:pl-8" : ""}`}
                        >
                          <p className="section-eyebrow">{section.label}</p>
                          <div className="divide-y divide-border/60">
                            {splitImpactLines(section.value).map((line, lineIdx) => {
                              const [rawLabel, ...rest] = line.split(":");
                              const hasLabel = rest.length > 0;
                              const label = hasLabel ? simplifyImpactLabel(rawLabel) : "Note";
                              const content = hasLabel ? rest.join(":").trim() : line;

                              return (
                                <div key={lineIdx} className="py-2.5 first:pt-0 last:pb-0">
                                  <p className="text-[11px] font-semibold text-accent mb-0.5">{label}</p>
                                  <p className="text-xs text-foreground/85 leading-relaxed">{content}</p>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Overall Impact Chart */}
                <div className="card-elevated p-6">
                  <div className="mb-4 flex items-center justify-between">
                    <p className="section-eyebrow">Overall Impact Score</p>
                    <span className="text-[11px] text-muted-foreground">0 – 100 scale</span>
                  </div>
                  <div className="chart-canvas">
                    <ResponsiveContainer width="100%" height={240}>
                      <BarChart data={getImpactChartData()} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--chart-grid))" vertical={false} />
                        <XAxis dataKey="name" stroke="hsl(var(--chart-axis))" fontSize={11} tickLine={false} axisLine={false} />
                        <YAxis stroke="hsl(var(--chart-axis))" fontSize={11} tickLine={false} axisLine={false} domain={[0, 100]} />
                        <Tooltip contentStyle={tooltipStyle} formatter={(val) => [`${val}%`, "Score"]} />
                        <Bar dataKey="score" fill="hsl(var(--chart-line-secondary))" radius={[4, 4, 0, 0]} maxBarSize={56} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Trend & Distribution Charts */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  <div className="card-elevated p-6">
                    <div className="mb-4 flex items-center justify-between">
                      <p className="section-eyebrow">Trend Forecast</p>
                      <div className="flex items-center gap-4 text-[11px] text-muted-foreground">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-2 w-2 rounded-sm bg-[hsl(var(--chart-line-gdp))]" />
                          GDP
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-2 w-2 rounded-sm bg-[hsl(var(--chart-line-sentiment))]" />
                          Inflation
                        </span>
                      </div>
                    </div>
                    <div className="chart-canvas">
                      <ResponsiveContainer width="100%" height={220}>
                        <LineChart data={getDynamicTrendData()} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--chart-grid))" vertical={false} />
                          <XAxis dataKey="month" stroke="hsl(var(--chart-axis))" fontSize={11} tickLine={false} axisLine={false} />
                          <YAxis stroke="hsl(var(--chart-axis))" fontSize={11} tickLine={false} axisLine={false} />
                          <Tooltip contentStyle={tooltipStyle} />
                          <Line type="monotone" dataKey="gdp" name="GDP" stroke="hsl(var(--chart-line-gdp))" strokeWidth={2} dot={{ r: 3 }} />
                          <Line type="monotone" dataKey="inflation" name="Inflation" stroke="hsl(var(--chart-line-sentiment))" strokeWidth={2} dot={{ r: 3 }} />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  <div className="card-elevated p-6">
                    <div className="mb-4 flex items-center justify-between">
                      <p className="section-eyebrow">Impact Distribution</p>
                      <span className="text-[11px] text-muted-foreground">By domain</span>
                    </div>
                    <div className="chart-canvas">
                      <ResponsiveContainer width="100%" height={220}>
                        <BarChart data={getDynamicComparisonData()} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--chart-grid))" vertical={false} />
                          <XAxis dataKey="name" stroke="hsl(var(--chart-axis))" fontSize={11} tickLine={false} axisLine={false} />
                          <YAxis stroke="hsl(var(--chart-axis))" fontSize={11} tickLine={false} axisLine={false} domain={[0, 100]} />
                          <Tooltip contentStyle={tooltipStyle} formatter={(val) => [`${val}%`, "Score"]} />
                          <Bar dataKey="value" fill="hsl(var(--chart-bar-positive))" radius={[4, 4, 0, 0]} maxBarSize={44} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </div>

                {/* Deep Sectioned Analysis */}
                <div className="space-y-4 pt-2">
                  <div>
                    <p className="section-eyebrow">Detailed Report</p>
                    <h3 className="mt-1 text-lg font-semibold tracking-tight text-foreground">
                      Section-by-Section Breakdown
                    </h3>
                  </div>
                  <SimulateErrorBoundary>
                    <SimulateResult
                      results={apiResults}
                      readySections={streamReadySections}
                      streaming={loading}
                    />
                  </SimulateErrorBoundary>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Fixed Bottom Composer */}
      <div className="fixed bottom-0 left-0 right-0 z-40 border-t border-border bg-background/95 backdrop-blur-md">
        <div className="mx-auto w-full max-w-5xl px-4 py-3 sm:px-6">
          <ChatInput
            onSendMessage={handleSendMessage}
            onUpload={handleDocumentUpload}
            isLoading={loading}
            isUploading={uploadingDoc}
            attachedDocument={attachedDoc}
            onRemoveAttachment={() => setAttachedDoc(null)}
          />
        </div>
      </div>
    </div>
  );
};

export default SimulatePolicyPage;
