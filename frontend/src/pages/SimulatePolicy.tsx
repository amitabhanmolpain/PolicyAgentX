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
  Cell,
  ReferenceLine,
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

const parseImpactPairs = (text: string): Array<{ label: string; content: string }> => {
  const rawLines = (text || "")
    .split(/\n+/)
    .map((l) => l.replace(/^[-•→*\s]+/, "").trim())
    .filter(Boolean);

  const pairs: Array<{ label: string; content: string }> = [];
  let pendingLabel: string | null = null;

  for (const line of rawLines) {
    // Handles "LABEL: value" OR "LABEL:\nvalue" cleanly with zero empty headers or "Note" rows
    const match = line.match(/^([A-Za-z][A-Za-z\s/_-]{1,36}):\s*(.*)$/);
    if (match) {
      const label = simplifyImpactLabel(match[1]);
      const rest = match[2].trim();
      if (rest) {
        pairs.push({ label, content: rest });
        pendingLabel = null;
      } else {
        pendingLabel = label;
      }
      continue;
    }

    if (pendingLabel) {
      pairs.push({ label: pendingLabel, content: line });
      pendingLabel = null;
    } else if (pairs.length > 0 && line.length < 180) {
      // Continuation line belongs to the previous note
      pairs[pairs.length - 1].content = `${pairs[pairs.length - 1].content} ${line}`.trim();
    } else {
      pairs.push({ label: "Finding", content: line });
    }
  }

  return pairs;
};

const NOT_A_POLICY_MESSAGE =
  "Please enter a policy proposal you plan to put into effect so I can simulate its impact before it goes live.\n\n" +
  "For example:\n" +
  "• Reduce GST on electric vehicles from 12% to 5%\n" +
  "• Provide free electricity up to 200 units for rural households\n" +
  "• Increase commercial parking fees by ₹20 per hour in Bengaluru";

const CASUAL_OR_OFFTOPIC = [
  "hi", "hello", "hey", "yo", "hola", "namaste", "gm", "gn",
  "good morning", "good afternoon", "good evening", "good night",
  "how are you", "who are you", "what is your name", "what can you do",
  "thanks", "thank you", "bye", "goodbye", "ok", "okay", "yes", "no",
  "test", "testing", "lol", "lmao", "haha", "help", "ping",
  "tell me a joke", "write a poem", "write a story", "write code",
  "write a python", "python code", "javascript code", "react component",
  "fix this error", "fix my code", "debug this", "cook", "recipe",
  "weather today", "cricket score", "who won", "best movie", "song lyrics",
  "best restaurant", "best pizza", "best biryani", "near me", "happy birthday",
  "love you", "are you human", "are you ai",
];

const POLICY_KEYWORDS = new Set([
  "tax", "taxes", "taxation", "gst", "tariff", "tariffs", "duty", "duties",
  "cess", "surcharge", "excise", "subsidy", "subsidies", "subsidize",
  "subsidise", "waive", "waiver", "loan", "loans", "pension", "salary",
  "salaries", "wage", "wages", "msp", "budget", "fund", "funding", "grant",
  "allowance", "stipend", "scholarship", "incentive", "rebate", "exemption",
  "exempt", "interest", "repo", "inflation", "fuel", "petrol", "diesel",
  "lpg", "electricity", "power", "water", "price", "prices", "fee", "fees",
  "toll", "fare", "fine", "fines", "penalty", "rent", "export", "exports",
  "import", "imports", "trade", "fdi", "investment", "privatize", "privatise",
  "disinvest", "nationalize", "rupee", "crore", "lakh", "free", "rs", "inr",
  "policy", "policies", "bill", "act", "law", "laws", "rule", "rules",
  "regulation", "regulations", "amend", "amendment", "repeal", "abolish",
  "remove", "ban", "restrict", "prohibit", "legalize", "legalise",
  "decriminalize", "mandate", "mandatory", "compulsory", "require", "limit",
  "cap", "quota", "reservation", "scheme", "yojana", "program", "programme",
  "reform", "reforms", "license", "licensing", "permit", "compliance",
  "governance", "election", "voting", "parliament", "cabinet", "ministry",
  "government", "govt", "state", "central", "union", "municipal",
  "panchayat", "court", "police", "army", "defence", "defense", "agnipath",
  "border", "visa", "citizenship", "waqf", "caa", "ucc", "nrc", "dpdp",
  "nep", "ayushman", "pmjay", "mgnrega", "kisan", "ordinance", "gazette",
  "farmer", "farmers", "agriculture", "agri", "crop", "crops", "ration",
  "pds", "health", "healthcare", "hospital", "medicine", "education",
  "school", "schools", "college", "university", "student", "students",
  "teacher", "teachers", "job", "jobs", "employment", "unemployment",
  "labour", "labor", "worker", "workers", "gig", "startup", "msme",
  "corporate", "bank", "banks", "banking", "insurance", "ev", "solar",
  "renewable", "carbon", "emission", "emissions", "plastic", "pollution",
  "environment", "forest", "land", "housing", "highway", "rail", "railway",
  "metro", "bus", "airport", "transport", "parking", "traffic", "telecom",
  "internet", "data", "privacy", "crypto", "betting", "gambling", "tobacco",
  "alcohol", "liquor", "women", "senior", "elderly", "rural", "urban",
  "welfare", "taxpayer", "commuter", "driver", "citizen", "citizens",
  "public", "retirement", "vehicle", "vehicles", "car", "cars", "suv",
]);

const POLICY_ACTION_WORDS = new Set([
  "increase", "decrease", "reduce", "raise", "cut", "remove", "abolish",
  "ban", "introduce", "launch", "implement", "make", "give", "provide",
  "waive", "mandate", "limit", "cap", "expand", "scrap", "allow",
  "legalize", "legalise", "privatize", "privatise", "subsidize", "subsidise",
  "tax", "charge", "replace", "extend", "double", "halve", "freeze",
  "hike", "lower", "enact", "draft", "restrict", "prohibit", "exempt",
  "repeal", "amend", "enforce", "build", "fund", "allocate", "slash",
]);

const STRONG_SINGLE_TERMS = new Set([
  "tax", "gst", "subsidy", "law", "bill", "act", "policy", "scheme",
  "reservation", "quota", "ban", "waiver", "pension", "tariff", "toll",
]);

const isPlayGameCommand = (text: string): boolean => {
  const normalized = (text || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/^[.!?,"'\s]+|[.!?,"'\s]+$/g, "");
  return normalized === "take some time";
};

function isNonPolicyPrompt(text: string): boolean {
  const cleaned = (text || "").trim().toLowerCase().replace(/\s+/g, " ").replace(/^[?!.,;:\s]+|[?!.,;:\s]+$/g, "");
  if (!cleaned) return true;
  const words = cleaned.match(/[a-z0-9]+/g) || [];
  if (words.length < 2) return true;

  const hasAction = words.some((w) => POLICY_ACTION_WORDS.has(w));
  const hasPolicyKeyword = words.some((w) => POLICY_KEYWORDS.has(w));

  if (CASUAL_OR_OFFTOPIC.includes(cleaned)) return true;
  if (CASUAL_OR_OFFTOPIC.some((p) => p.length >= 6 && cleaned.includes(p)) && !hasAction) return true;

  const questionStarters = [
    "what is ", "what are ", "who is ", "who was ", "when was ", "where is ",
    "explain ", "define ", "tell me about ", "how does ", "why is ", "can you tell ",
  ];
  if (questionStarters.some((q) => cleaned.startsWith(q)) && !hasAction) return true;

  if (!hasPolicyKeyword) return true;
  if (words.length <= 3 && !hasAction && !words.some((w) => STRONG_SINGLE_TERMS.has(w))) return true;
  return false;
}

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  variant?: "default" | "blocked";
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
  const [gameOnlyMode, setGameOnlyMode] = useState(false);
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
    setGameOnlyMode(false);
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
      const docType = extracted.validation?.document_type || "Policy document";
      toast({
        title: "Policy document verified",
        description: `${docType} · ${(extracted.char_count / 1000).toFixed(1)}k chars from ${extracted.filename}. Press Send to simulate.`,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Failed to validate document.";
      toast({
        variant: "destructive",
        title: "Document rejected",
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

    const userMsg: Message = { id: Date.now().toString(), role: "user", content: displayMessage };

    // Secret standalone game mode: ONLY the exact phrase "take some time" opens the game with no policy shown
    if (!docSnapshot && isPlayGameCommand(trimmed)) {
      setShowResults(false);
      setApiResults(null);
      setDismissedResultAlert(false);
      setLoading(false);
      setGameOnlyMode(true);
      setMessages([userMsg]);
      return;
    }

    // Immediately block non-policy text inputs before starting loading, Dino game, or API calls
    if (!docSnapshot && isNonPolicyPrompt(trimmed)) {
      setGameOnlyMode(false);
      const blockedMsg: Message = {
        id: `blocked-${Date.now()}`,
        role: "assistant",
        content: NOT_A_POLICY_MESSAGE,
        variant: "blocked",
      };
      setMessages((prev) => [...prev, userMsg, blockedMsg]);
      return;
    }

    setGameOnlyMode(false);
    setAttachedDoc(null);
    setShowResults(false);
    setDismissedResultAlert(false);
    setApiResults(null);
    setStreamReadySections([]);
    setStreamProgress(5);
    setStreamLabel("Starting simulation...");
    setStreamElapsedSec(0);
    setLoading(true);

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

          if (event.type === "macro") {
            partialResult = {
              ...partialResult,
              domain_scores: event.domain_scores as SimulationResult["domain_scores"],
              domain_notes: event.domain_notes as SimulationResult["domain_notes"],
              trend_forecast: event.trend_forecast as SimulationResult["trend_forecast"],
              economic_impact: String(event.economic_impact || ""),
              social_impact: String(event.social_impact || ""),
              business_impact: String(event.business_impact || ""),
              government_impact: String(event.government_impact || ""),
            };
            setApiResults({ ...partialResult });
            setShowResults(true);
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

  const parseSignedCrores = (val?: string): number | null => {
    if (!val) return null;
    const upper = val.toUpperCase();
    if (upper.includes("NOT ESTIMATED") || upper.includes("UNAVAILABLE")) return null;
    const nums = val.match(/\d+(?:,\d+)*(?:\.\d+)?/g) || [];
    if (nums.length === 0) return null;
    const clean = (s: string) => Number(s.replace(/,/g, ""));
    let mid = clean(nums[0]);
    if (nums.length >= 2 && val.includes("-")) {
      mid = (clean(nums[0]) + clean(nums[1])) / 2;
    }
    const lower = val.toLowerCase();
    if (lower.includes("lakh crore")) mid *= 100_000;
    else if (lower.includes("lakh") && !lower.includes("crore")) mid /= 100;
    const isNegative = /\b(COST|LOSS|SPEND|DEFICIT)\b/.test(upper) || /^\s*-/.test(val);
    return Math.round(isNegative ? -Math.abs(mid) : Math.abs(mid));
  };

  // Real AI-scored domain ratings (null when not yet computed — zero fake 50% defaults!)
  const realScores = apiResults?.domain_scores;
  const hasRealScores = Boolean(
    realScores &&
      (realScores.economic || realScores.social || realScores.business || realScores.government)
  );

  const domainScoreCards = [
    {
      label: "Economic",
      score: realScores?.economic?.score ?? null,
      rationale: realScores?.economic?.rationale || "",
      bar: "bg-[hsl(var(--chart-line-gdp))]",
    },
    {
      label: "Social",
      score: realScores?.social?.score ?? null,
      rationale: realScores?.social?.rationale || "",
      bar: "bg-[hsl(var(--chart-line-employment))]",
    },
    {
      label: "Business",
      score: realScores?.business?.score ?? null,
      rationale: realScores?.business?.rationale || "",
      bar: "bg-[hsl(var(--chart-line-primary))]",
    },
    {
      label: "Government",
      score: realScores?.government?.score ?? null,
      rationale: realScores?.government?.rationale || "",
      bar: "bg-[hsl(var(--chart-line-sentiment))]",
    },
  ];

  const getImpactChartData = () =>
    domainScoreCards
      .filter((d) => typeof d.score === "number")
      .map((d) => ({ name: d.label, score: d.score as number }));

  const realTrendData = Array.isArray(apiResults?.trend_forecast)
    ? apiResults!.trend_forecast
    : [];

  const fiscalTimelineData = (() => {
    const tl = apiResults?.frontend_cards?.timeline;
    if (!tl) return [];
    const entries = [
      { period: "Year 1", raw: tl.year_1?.inr_crore_estimate },
      { period: "Year 2–3", raw: tl.year_2_3?.inr_crore_estimate },
      { period: "Year 5", raw: tl.year_5?.inr_crore_estimate },
      { period: "Year 10", raw: tl.year_10?.inr_crore_estimate },
    ];
    return entries
      .map((e) => ({ period: e.period, crores: parseSignedCrores(e.raw), raw: e.raw || "" }))
      .filter((e): e is { period: string; crores: number; raw: string } => e.crores !== null);
  })();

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
      <div className="border-b border-border bg-card/90 backdrop-blur-sm">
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
            {((loading && !showResults) || gameOnlyMode) && (
              <motion.div
                key="dino-loading-game"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.2 }}
                className="relative rounded-lg border border-border bg-card p-5"
              >
                {gameOnlyMode && !loading && (
                  <div className="mb-3 flex items-center justify-between border-b border-border/70 pb-2.5">
                    <p className="text-xs font-medium text-muted-foreground">
                      Break mode · Take some time
                    </p>
                    <button
                      type="button"
                      onClick={() => setGameOnlyMode(false)}
                      aria-label="Close game"
                      className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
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

                {/* 4-column real AI-scored strip */}
                {hasRealScores && (
                  <div className="card-elevated overflow-hidden">
                    <div className="grid grid-cols-2 divide-y divide-border md:grid-cols-4 md:divide-x md:divide-y-0">
                      {domainScoreCards.map((r, idx) => {
                        const score = r.score ?? 0;
                        const rating =
                          r.score === null
                            ? "Pending"
                            : score >= 65
                              ? "Favorable"
                              : score >= 40
                                ? "Mixed"
                                : "Adverse";
                        const ratingClass =
                          r.score === null
                            ? "text-muted-foreground"
                            : score >= 65
                              ? "text-success"
                              : score >= 40
                                ? "text-warning"
                                : "text-destructive";
                        return (
                          <div
                            key={r.label}
                            className={`p-5 flex flex-col justify-between ${idx % 2 === 1 ? "border-l border-border md:border-l-0" : ""}`}
                          >
                            <div>
                              <div className="flex items-center justify-between gap-2">
                                <p className="text-xs font-medium text-muted-foreground">{r.label}</p>
                                <span className={`text-[11px] font-medium ${ratingClass}`}>{rating}</span>
                              </div>
                              <p className="metric-value mt-2 text-3xl font-semibold tracking-tight text-foreground">
                                {r.score !== null ? (
                                  <>
                                    {r.score}
                                    <span className="text-base font-medium text-muted-foreground ml-0.5">/100</span>
                                  </>
                                ) : (
                                  <span className="text-muted-foreground text-xl">—</span>
                                )}
                              </p>
                              <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                                <div
                                  className={`h-full rounded-full transition-all duration-500 ${r.bar}`}
                                  style={{ width: `${r.score ?? 0}%` }}
                                />
                              </div>
                            </div>
                            {r.rationale && (
                              <p className="mt-2.5 text-[11px] leading-snug text-muted-foreground">
                                {r.rationale}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Impact Summary Notes (structured domain_notes primary, clean parser fallback) */}
                {apiResults && (apiResults.domain_notes || apiResults.economic_impact || apiResults.business_impact) && (
                  <div className="card-elevated p-6">
                    <div className="mb-5 flex items-center justify-between border-b border-border/70 pb-3.5">
                      <p className="text-[15px] font-semibold tracking-tight text-foreground">Impact Summary Notes</p>
                      <span className="text-[11px] text-muted-foreground">Policy-specific findings</span>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                      {[
                        {
                          title: "Economic & Social",
                          items: [
                            ...(apiResults.domain_notes?.economic?.map((n) => ({ label: n.label, content: n.text })) ||
                              parseImpactPairs(apiResults.economic_impact || "")),
                            ...(apiResults.domain_notes?.social?.map((n) => ({ label: n.label, content: n.text })) ||
                              parseImpactPairs(apiResults.social_impact || "")),
                          ],
                        },
                        {
                          title: "Business & Government",
                          items: [
                            ...(apiResults.domain_notes?.business?.map((n) => ({ label: n.label, content: n.text })) ||
                              parseImpactPairs(apiResults.business_impact || "")),
                            ...(apiResults.domain_notes?.government?.map((n) => ({ label: n.label, content: n.text })) ||
                              parseImpactPairs(apiResults.government_impact || "")),
                          ],
                        },
                      ].map((section, sIdx) => (
                        <div
                          key={section.title}
                          className={`space-y-3.5 ${sIdx === 1 ? "md:border-l md:border-border/70 md:pl-8" : ""}`}
                        >
                          <p className="section-eyebrow">{section.title}</p>
                          <div className="divide-y divide-border/60">
                            {section.items.length === 0 ? (
                              loading ? (
                                <div className="space-y-3 py-2" aria-busy="true">
                                  <div className="space-y-1.5">
                                    <div className="card-shimmer h-3 w-24 rounded" />
                                    <div className="card-shimmer h-3.5 w-full rounded" />
                                  </div>
                                  <div className="space-y-1.5">
                                    <div className="card-shimmer h-3 w-28 rounded" />
                                    <div className="card-shimmer h-3.5 w-5/6 rounded" />
                                  </div>
                                  <p className="text-[11px] text-accent font-medium">Loading...</p>
                                </div>
                              ) : (
                                <p className="text-xs text-muted-foreground py-2">Not estimated</p>
                              )
                            ) : (
                              section.items.map((pair, idx) => (
                                <div key={idx} className="py-2.5 first:pt-0 last:pb-0">
                                  <p className="text-[11px] font-semibold text-accent mb-0.5">{pair.label}</p>
                                  <p className="text-xs text-foreground/85 leading-relaxed">{pair.content}</p>
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Domain Impact Score Chart (single clean bar chart, neutral 50 reference line) */}
                {hasRealScores && (
                  <div className="card-elevated p-6">
                    <div className="mb-4 flex items-center justify-between">
                      <p className="section-eyebrow">Domain Impact Rating</p>
                      <span className="text-[11px] text-muted-foreground">0 = severe harm · 50 = neutral · 100 = strong gain</span>
                    </div>
                    <div className="chart-canvas">
                      <ResponsiveContainer width="100%" height={230}>
                        <BarChart data={getImpactChartData()} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--chart-grid))" vertical={false} />
                          <XAxis dataKey="name" stroke="hsl(var(--chart-axis))" fontSize={11} tickLine={false} axisLine={false} />
                          <YAxis stroke="hsl(var(--chart-axis))" fontSize={11} tickLine={false} axisLine={false} domain={[0, 100]} />
                          <ReferenceLine y={50} stroke="hsl(var(--muted-foreground))" strokeDasharray="4 4" strokeOpacity={0.5} />
                          <Tooltip contentStyle={tooltipStyle} formatter={(val) => [`${val} / 100`, "Rating"]} />
                          <Bar dataKey="score" radius={[4, 4, 0, 0]} maxBarSize={56}>
                            {getImpactChartData().map((entry) => (
                              <Cell
                                key={entry.name}
                                fill={
                                  entry.score >= 65
                                    ? "hsl(var(--success))"
                                    : entry.score >= 40
                                      ? "hsl(var(--warning))"
                                      : "hsl(var(--destructive))"
                                }
                              />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}

                {/* Real Macroeconomic Trajectory + Multi-Year Net Fiscal Impact (2 distinct charts!) */}
                {(realTrendData.length > 0 || fiscalTimelineData.length > 0) && (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                    {realTrendData.length > 0 && (
                      <div className="card-elevated p-6">
                        <div className="mb-4 flex items-center justify-between">
                          <p className="section-eyebrow">Macroeconomic Trajectory (%)</p>
                          <div className="flex items-center gap-4 text-[11px] text-muted-foreground">
                            <span className="inline-flex items-center gap-1.5">
                              <span className="h-2 w-2 rounded-sm bg-[hsl(var(--chart-line-gdp))]" />
                              GDP Growth
                            </span>
                            <span className="inline-flex items-center gap-1.5">
                              <span className="h-2 w-2 rounded-sm bg-[hsl(var(--chart-line-sentiment))]" />
                              CPI Inflation
                            </span>
                          </div>
                        </div>
                        <div className="chart-canvas">
                          <ResponsiveContainer width="100%" height={230}>
                            <LineChart data={realTrendData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--chart-grid))" vertical={false} />
                              <XAxis dataKey="period" stroke="hsl(var(--chart-axis))" fontSize={11} tickLine={false} axisLine={false} />
                              <YAxis stroke="hsl(var(--chart-axis))" fontSize={11} tickLine={false} axisLine={false} domain={["auto", "auto"]} />
                              <ReferenceLine y={0} stroke="hsl(var(--muted-foreground))" strokeOpacity={0.4} />
                              <Tooltip contentStyle={tooltipStyle} formatter={(val) => [`${val}%`, ""]} />
                              <Line type="monotone" dataKey="gdp" name="GDP Growth (%)" stroke="hsl(var(--chart-line-gdp))" strokeWidth={2} dot={{ r: 3 }} />
                              <Line type="monotone" dataKey="inflation" name="CPI Inflation (%)" stroke="hsl(var(--chart-line-sentiment))" strokeWidth={2} dot={{ r: 3 }} />
                            </LineChart>
                          </ResponsiveContainer>
                        </div>
                        <p className="mt-2.5 text-[11px] text-muted-foreground">
                          Baseline reference: India GDP ~6.5%, CPI inflation ~4.8%.
                        </p>
                      </div>
                    )}

                    {fiscalTimelineData.length > 0 && (
                      <div className="card-elevated p-6">
                        <div className="mb-4 flex items-center justify-between">
                          <p className="section-eyebrow">Net Fiscal Impact (₹ Crore)</p>
                          <div className="flex items-center gap-4 text-[11px] text-muted-foreground">
                            <span className="inline-flex items-center gap-1.5">
                              <span className="h-2 w-2 rounded-sm bg-success" />
                              Gain
                            </span>
                            <span className="inline-flex items-center gap-1.5">
                              <span className="h-2 w-2 rounded-sm bg-destructive" />
                              Cost / Loss
                            </span>
                          </div>
                        </div>
                        <div className="chart-canvas">
                          <ResponsiveContainer width="100%" height={230}>
                            <BarChart data={fiscalTimelineData} margin={{ top: 8, right: 12, left: -4, bottom: 0 }}>
                              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--chart-grid))" vertical={false} />
                              <XAxis dataKey="period" stroke="hsl(var(--chart-axis))" fontSize={11} tickLine={false} axisLine={false} />
                              <YAxis
                                stroke="hsl(var(--chart-axis))"
                                fontSize={10}
                                tickLine={false}
                                axisLine={false}
                                tickFormatter={(v: number) =>
                                  Math.abs(v) >= 100_000
                                    ? `${(v / 100_000).toFixed(1)}L`
                                    : Math.abs(v) >= 1000
                                      ? `${(v / 1000).toFixed(0)}k`
                                      : `${v}`
                                }
                              />
                              <ReferenceLine y={0} stroke="hsl(var(--muted-foreground))" strokeOpacity={0.6} />
                              <Tooltip
                                contentStyle={tooltipStyle}
                                formatter={(val: number) => [
                                  `${val < 0 ? "-" : "+"}₹${Math.abs(val).toLocaleString("en-IN")} Cr`,
                                  "Net Fiscal",
                                ]}
                              />
                              <Bar dataKey="crores" radius={[4, 4, 0, 0]} maxBarSize={48}>
                                {fiscalTimelineData.map((entry) => (
                                  <Cell
                                    key={entry.period}
                                    fill={entry.crores >= 0 ? "hsl(var(--success))" : "hsl(var(--destructive))"}
                                  />
                                ))}
                              </Bar>
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                        <p className="mt-2.5 text-[11px] text-muted-foreground">
                          Negative values represent government cost or lost revenue.
                        </p>
                      </div>
                    )}
                  </div>
                )}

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
