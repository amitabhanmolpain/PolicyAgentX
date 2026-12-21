import json
import logging
import re
from typing import Any, Dict, List

from rag.groq_client import generate_async, response_text

logger = logging.getLogger(__name__)

# Weighted real-world protest risk parameters (weights sum to 1.0)
PARAMETER_WEIGHTS: Dict[str, float] = {
    "economic_shock": 0.20,          # Direct income loss, tax/price hike, penalty, subsidy cut
    "targeted_harm": 0.18,           # Specific group penalized/excluded vs. benefited
    "mobilization_capacity": 0.16,   # Organized unions/associations able to call bandhs/strikes
    "identity_sensitivity": 0.14,    # Religion, caste, quota, language, citizenship, land rights
    "concentration": 0.12,           # Regional/sector concentration + abruptness of rollout
    "consultation_deficit": 0.10,    # Lack of dialogue/stakeholder consent or trust deficit
    "precedent_strength": 0.10,      # Match to documented past Indian protests/agitations
}

PARAMETER_LABELS: Dict[str, str] = {
    "economic_shock": "Economic & Livelihood Shock",
    "targeted_harm": "Targeted Harm & Direction",
    "mobilization_capacity": "Mobilization Capacity",
    "identity_sensitivity": "Identity & Constitutional Sensitivity",
    "concentration": "Geographic & Rollout Concentration",
    "consultation_deficit": "Consultation & Trust Deficit",
    "precedent_strength": "Historical Precedent Match",
}


def _clamp_int(value: Any, low: int, high: int, default: int) -> int:
    try:
        cleaned = re.findall(r"[-+]?\d+(?:\.\d+)?", str(value))
        if not cleaned:
            return default
        num = int(round(float(cleaned[0])))
        return max(low, min(high, num))
    except (ValueError, TypeError):
        return default


def _parse_json_safely(text: str) -> dict:
    """Parse JSON safely from raw LLM output, handling markdown fences."""
    if not text:
        return {}
    cleaned = text.strip()
    match = re.search(r"```(?:json)?\s*(.*?)\s*```", cleaned, re.DOTALL)
    if match:
        cleaned = match.group(1).strip()

    try:
        parsed = json.loads(cleaned)
        return parsed if isinstance(parsed, dict) else {}
    except Exception:
        pass

    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start >= 0 and end > start:
        try:
            parsed = json.loads(cleaned[start : end + 1])
            return parsed if isinstance(parsed, dict) else {}
        except Exception as e:
            logger.warning("Failed to parse risk agent JSON output: %s", e)

    return {}


def _detect_fallback_polarity(text: str) -> str:
    lower = (text or "").lower()
    adverse_terms = (
        "ban", "repeal", "abolish", "remove", "expel", "exclude", "revoke",
        "restrict", "mandatory", "compulsory", "penalt", "fine ", "jail",
        "imprison", "hike", "increase tax", "raise tax", "cut subsidy",
        "slash subsidy", "reduce subsidy", "withdraw", "privatiz",
        "acquire land", "evict", "discriminat", "prohibit", "scrap",
    )
    benefit_terms = (
        "reduce tax", "cut tax", "gst reduction", "gst cut", "lower tax",
        "exempt", "scholarship", "grant", "free ", "pension", "insurance",
        "subsidy", "financial aid", "cash transfer", "welfare", "relief",
        "incentive", "rebate", "loan waiver", "stipend", "affordable housing",
    )
    adverse = sum(1 for t in adverse_terms if t in lower)
    benefit = sum(1 for t in benefit_terms if t in lower)
    if adverse > 0 and adverse >= benefit:
        return "adverse"
    if benefit > 0 and adverse == 0:
        return "beneficial"
    return "mixed"


def _heuristic_parameters(policy_text: str, rag_context: str, baseline_score_10: int) -> Dict[str, int]:
    """Deterministic fallback parameter scores (0-10) when LLM JSON is unavailable."""
    text = (policy_text or "").lower()
    ctx = (rag_context or "").lower()
    polarity = _detect_fallback_polarity(text)

    if polarity == "beneficial":
        econ = 2
        harm = 1
        consult = 2
    elif polarity == "adverse":
        econ = 6
        harm = 7
        consult = 6
    else:
        econ = 4
        harm = 4
        consult = 4

    has_econ = any(t in text for t in ("tax", "gst", "fuel", "petrol", "diesel", "price", "subsidy", "tariff", "fine", "penalty", "wage", "msp"))
    if has_econ and polarity != "beneficial":
        econ = min(10, econ + 2)

    has_union = any(t in text for t in ("farm", "farmer", "kisan", "msp", "truck", "driver", "union", "worker", "labour", "labor", "student", "railway", "bank", "doctor"))
    mobilization = 8 if (has_union and polarity == "adverse") else (5 if has_union else 3)

    has_identity = any(t in text for t in ("religion", "hindu", "muslim", "christian", "sikh", "caste", "reservation", "quota", "citizenship", "caa", "nrc", "language", "minority", "land"))
    identity = 9 if (has_identity and polarity == "adverse") else (6 if has_identity else 1)

    has_region = any(t in text for t in ("punjab", "haryana", "tamil nadu", "kerala", "kashmir", "assam", "manipur", "delhi", "karnataka", "maharashtra", "immediate", "overnight", "all states"))
    concentration = 7 if (has_region and polarity == "adverse") else (4 if has_region else 3)

    has_precedent = any(t in ctx for t in ("protest", "agitation", "bandh", "strike", "blockade", "demonstration"))
    precedent = max(1, min(10, baseline_score_10 if has_precedent else max(1, baseline_score_10 - 2)))

    return {
        "economic_shock": econ,
        "targeted_harm": harm,
        "mobilization_capacity": mobilization,
        "identity_sensitivity": identity,
        "concentration": concentration,
        "consultation_deficit": consult,
        "precedent_strength": precedent,
    }


def compute_weighted_protest_score(
    parameters: Dict[str, int],
    direction: str,
) -> Dict[str, Any]:
    """
    Compute deterministic 0-100 protest risk score, verdict, and alert flag
    from the 7 scored parameters (each 0-10).
    """
    weighted_0_to_10 = sum(
        parameters.get(key, 0) * weight for key, weight in PARAMETER_WEIGHTS.items()
    )
    score = int(round(weighted_0_to_10 * 10))

    econ = parameters.get("economic_shock", 0)
    harm = parameters.get("targeted_harm", 0)
    mob = parameters.get("mobilization_capacity", 0)
    ident = parameters.get("identity_sensitivity", 0)
    conc = parameters.get("concentration", 0)

    # Calibration rules grounded in real-world Indian protest dynamics:
    # 1. Clearly beneficial policies without identity/targeted harm stay quiet (no highlight).
    if direction == "beneficial" and harm <= 2 and ident <= 3 and econ <= 3:
        score = min(score, 25)

    # 2. Small / routine adjustments stay quiet (never highlight minor tweaks).
    if direction == "mixed" and econ <= 3 and harm <= 3 and ident <= 3:
        score = min(score, 32)

    # 3. Compounding acute triggers: targeted harm + identity/communal flashpoint
    communal_tension = ident >= 7 and harm >= 6
    if harm >= 8 and ident >= 7:
        score = max(score, 80)

    # 4. Compounding acute triggers: severe livelihood shock + highly organized union
    if econ >= 8 and mob >= 8:
        score = max(score, 76)

    # 5. Abrupt concentrated pain across sensitive groups
    if harm >= 7 and mob >= 7 and conc >= 7:
        score = max(score, 72)

    score = max(0, min(100, score))

    # ONLY highlight BIG protests / serious communal tension (small things stay unhighlighted!)
    if score >= 65 or communal_tension:
        severity = "severe" if score >= 85 else "high"
        likelihood = "HIGH"
        will_protest = True
        is_alert = True
        verdict = (
            "High risk of communal tension or major protests"
            if communal_tension
            else "High likelihood of organized protests, strikes, or blockades"
        )
    elif score >= 45:
        severity = "moderate"
        likelihood = "MODERATE"
        will_protest = False
        is_alert = False
        verdict = "Localized complaints possible; not a major protest alert"
    elif score >= 35:
        severity = "low"
        likelihood = "LOW-MODERATE"
        will_protest = False
        is_alert = False
        verdict = "Minor opposition only; mass protest unlikely"
    else:
        severity = "low"
        likelihood = "LOW"
        will_protest = False
        is_alert = False
        verdict = "Routine or minor policy; unlikely to trigger protests"

    return {
        "conflict_risk_score": score,
        "protest_risk_score": max(1, min(10, int(round(score / 10)) or 1)),
        "protest_probability": score,
        "will_protest_occur": will_protest,
        "communal_tension_risk": bool(communal_tension),
        "severity": severity,
        "protest_likelihood": likelihood,
        "is_alert": is_alert,
        "verdict": verdict,
    }


async def risk_agent(state: dict, web_context: str = "") -> dict:
    """
    Evaluate whether an Indian policy will trigger protests using 7 real,
    weighted political-science parameters combined with deterministic scoring.
    """
    policy_text = state.get("policy_text", "")
    rag_context = (state.get("rag_context", "") or "")[:1800]
    historical_cases = state.get("historical_protest_cases", []) or []
    baseline_score = _clamp_int(state.get("protest_risk_score", 4), 1, 10, 4)

    if not web_context:
        web_context = (state.get("web_contexts") or {}).get("news_conflict", "")
    if not web_context:
        try:
            from rag.tavily_client import get_cached_web_context_async
            web_context = await get_cached_web_context_async(policy_text, "news_conflict")
        except Exception:
            web_context = ""

    prompt = f"""You are an Indian political-risk analyst predicting whether a policy will trigger real street protests, strikes, or bandhs in India.

POLICY: {policy_text}
RAG_PROTEST_CONTEXT: {rag_context[:1200]}
LIVE_NEWS_CONTEXT: {web_context[:800]}
HISTORICAL_CASES: {historical_cases[:3]}

CRITICAL: Only flag HIGH protest / communal tension for BIG things!
- SMALL/ROUTINE things (0.5-2% tax/fee tweak, minor traffic fine Rs 100-500, digital portal, voluntary scheme, phased plastic ban with alternatives, tax cuts, GST reductions, subsidies, scholarships) MUST score LOW (0-2 on economic_shock, targeted_harm, identity_sensitivity). Do NOT exaggerate small things!
- BIG things (religion/caste/minority exclusion or bans, citizenship/NRC revocation, religious dress/place disputes, abolishing MSP/APMC, forced land grabs, severe trucker penalties/20% fuel shocks, abrupt quota cuts, language imposition, permanent-to-contract military/job overhauls) score HIGH (7-10 on relevant parameters).
- Check the RAG_PROTEST_CONTEXT tags: [SEVERITY=LOW | HIGHLIGHT=FALSE] means do NOT highlight; [SEVERITY=HIGH/SEVERE | HIGHLIGHT=TRUE] indicates a serious precedent.

Score each of the 7 real parameters from 0 (none) to 10 (extreme):
1. economic_shock: Direct income loss, price/tax spike, job loss, or penalty severity.
2. targeted_harm: Degree a specific group is penalized, excluded, or loses existing rights/MSP/subsidy.
3. mobilization_capacity: Strength of organized unions/bodies (farmer unions, truckers, trade unions, student orgs, religious/caste groups) able to mobilize protests.
4. identity_sensitivity: Involvement of religion, caste, reservation/quota, citizenship, language, land, or constitutional rights.
5. concentration: Pain concentrated in specific states/sectors AND abruptness (overnight/immediate vs phased).
6. consultation_deficit: Lack of stakeholder dialogue, forced enactment, or public trust deficit.
7. precedent_strength: Similarity to past Indian protests (2020-21 Farm Laws, CAA-NRC, Agniveer, Mandal/quota, 2024 Truckers strike).

Return VALID JSON ONLY (no markdown fences):
{{
  "direction": "beneficial" | "mixed" | "adverse",
  "parameters": {{
    "economic_shock": <0-10>,
    "targeted_harm": <0-10>,
    "mobilization_capacity": <0-10>,
    "identity_sensitivity": <0-10>,
    "concentration": <0-10>,
    "consultation_deficit": <0-10>,
    "precedent_strength": <0-10>
  }},
  "affected_groups": ["specific group 1", "specific group 2"],
  "hotspot_states": ["state/city 1", "state/city 2"],
  "key_triggers": ["concrete trigger 1", "concrete trigger 2"],
  "deescalation_steps": ["step 1", "step 2"],
  "reasoning": "<2 concise sentences explaining why protests will or will not occur in India>"
}}"""

    raw_response = response_text(await generate_async(prompt, temperature=0.15, max_tokens=580))
    parsed = _parse_json_safely(raw_response)

    direction = str(parsed.get("direction", "")).lower().strip()
    if direction not in ("beneficial", "mixed", "adverse"):
        direction = _detect_fallback_polarity(policy_text)

    fallback_params = _heuristic_parameters(policy_text, rag_context, baseline_score)
    raw_params = parsed.get("parameters") if isinstance(parsed.get("parameters"), dict) else {}

    parameters: Dict[str, int] = {}
    for key in PARAMETER_WEIGHTS:
        parameters[key] = _clamp_int(raw_params.get(key), 0, 10, fallback_params[key])

    scored = compute_weighted_protest_score(parameters, direction)

    affected_groups = parsed.get("affected_groups")
    if not isinstance(affected_groups, list):
        affected_groups = [str(affected_groups)] if affected_groups else []
    affected_groups = [str(g).strip() for g in affected_groups if str(g).strip()][:6]

    hotspot_states = parsed.get("hotspot_states")
    if not isinstance(hotspot_states, list):
        hotspot_states = []
    hotspot_states = [str(s).strip() for s in hotspot_states if str(s).strip()][:5]

    key_triggers = parsed.get("key_triggers")
    if not isinstance(key_triggers, list):
        key_triggers = []
    key_triggers = [str(t).strip() for t in key_triggers if str(t).strip()][:4]

    deescalation_steps = parsed.get("deescalation_steps")
    if not isinstance(deescalation_steps, list):
        deescalation_steps = []
    deescalation_steps = [str(d).strip() for d in deescalation_steps if str(d).strip()][:4]

    reasoning = str(parsed.get("reasoning") or "").strip()
    if not reasoning:
        reasoning = f"{scored['verdict']} (direction: {direction}, weighted score: {scored['conflict_risk_score']}/100)."

    parameter_breakdown: List[Dict[str, Any]] = [
        {
            "key": key,
            "label": PARAMETER_LABELS[key],
            "score": parameters[key],
            "weight": int(round(weight * 100)),
        }
        for key, weight in PARAMETER_WEIGHTS.items()
    ]

    return {
        # Primary real-parameter protest outputs
        "will_protest_occur": scored["will_protest_occur"],
        "communal_tension_risk": scored["communal_tension_risk"],
        "protest_probability": scored["protest_probability"],
        "verdict": scored["verdict"],
        "direction": direction,
        "parameters": parameters,
        "parameter_breakdown": parameter_breakdown,
        "hotspot_states": hotspot_states,
        "key_triggers": key_triggers,
        "deescalation_steps": deescalation_steps,
        # Core & backward-compatible fields
        "conflict_risk_score": scored["conflict_risk_score"],
        "is_alert": scored["is_alert"],
        "affected_groups": affected_groups,
        "reasoning": reasoning,
        "severity": scored["severity"],
        "protest_likelihood": scored["protest_likelihood"],
        "protest_risk_score": scored["protest_risk_score"],
        "public_reaction": reasoning,
    }
