from typing import Dict, List

from rag.policy_rag_retriever import PolicyRAGRetriever


def _extract_cases(context: str, limit: int = 3) -> List[str]:
    """Extract short historical protest case snippets from retrieved context."""
    lines = [line.strip("- \t") for line in (context or "").splitlines()]
    candidates = [line for line in lines if line and len(line) > 30]
    return candidates[:limit]


def _detect_policy_polarity(text: str) -> str:
    """Distinguish coercive/harmful proposals from clearly beneficial ones."""
    lower = (text or "").lower()

    adverse_terms = (
        "ban", "repeal", "abolish", "remove", "expel", "exclude", "revoke",
        "restrict", "mandatory", "compulsory", "penalt", "fine ", "jail",
        "imprison", "hike", "increase tax", "raise tax", "cut subsidy",
        "slash subsidy", "reduce subsidy", "withdraw", "terminate",
        "privatiz", "acquire land", "evict", "demolish", "discriminat",
        "disallow", "prohibit", "freeze wage", "cut pension", "scrap",
    )
    benefit_terms = (
        "reduce tax", "cut tax", "tax cut", "gst reduction", "gst cut",
        "lower tax", "lower gst", "exempt", "scholarship", "grant",
        "free ", "pension", "insurance", "subsidy", "financial aid",
        "cash transfer", "welfare", "relief", "incentive", "rebate",
        "loan waiver", "stipend", "bonus", "increase wage", "raise wage",
        "minimum wage hike", "expand", "invest", "build hospital",
        "build school", "affordable housing",
    )

    adverse_hits = sum(1 for t in adverse_terms if t in lower)
    benefit_hits = sum(1 for t in benefit_terms if t in lower)

    if adverse_hits > 0 and adverse_hits >= benefit_hits:
        return "adverse"
    if benefit_hits > 0 and adverse_hits == 0:
        return "beneficial"
    return "mixed"


def _score_protest_risk(policy_text: str, context: str) -> int:
    """
    Polarity-aware heuristic 1-10 baseline protest risk score.
    Unlike raw keyword counting, beneficial measures (e.g., GST cuts, welfare grants)
    do not get penalized simply for mentioning sensitive groups like farmers or students.
    """
    text = (policy_text or "").lower()
    ctx = (context or "").lower()
    polarity = _detect_policy_polarity(text)

    if polarity == "beneficial":
        score = 2
    elif polarity == "adverse":
        score = 5
    else:
        score = 3

    identity_terms = (
        "religion", "hindu", "muslim", "christian", "sikh", "caste",
        "citizenship", "nrc", "caa", "language", "reservation", "quota",
        "minority", "tribal", "sc/st", "obc", "temple", "mosque",
    )
    organized_group_terms = (
        "farm", "farmer", "kisan", "msp", "truck", "driver", "transporter",
        "union", "labour", "labor", "worker", "employee", "student",
        "agniveer", "railway", "bank", "doctor", "teacher", "land",
        "water", "cauvery",
    )
    economic_pain_terms = (
        "fuel", "petrol", "diesel", "lpg", "price", "inflation", "tariff",
        "tax", "gst", "toll", "electricity", "fine", "penalty", "layoff",
    )

    has_identity = any(t in text for t in identity_terms)
    has_organized = any(t in text for t in organized_group_terms)
    has_econ_pain = any(t in text for t in economic_pain_terms)

    if polarity == "adverse":
        if has_identity:
            score += 3
        if has_organized:
            score += 2
        if has_econ_pain:
            score += 1
    elif polarity == "mixed":
        if has_identity:
            score += 2
        if has_organized:
            score += 1
        if has_econ_pain:
            score += 1
    else:
        # Beneficial policies only carry mild backlash risk around quotas/zero-sum redistribution
        if any(t in text for t in ("reservation", "quota", "caste", "religion", "loan waiver")):
            score += 2

    if any(t in ctx for t in ("bandh", "blockade", "agitation", "strike", "riot", "violence", "mass protest")):
        if polarity != "beneficial":
            score += 1

    return max(1, min(10, score))


def rag_node(state: Dict) -> Dict:
    """Retrieve protest context for the policy and attach it to graph state."""
    policy_text = state.get("policy_text", "")
    if not policy_text:
        return {
            "rag_context": "",
            "historical_protest_cases": [],
            "protest_risk_score": 1,
            "rag_source": "none",
        }

    retriever = PolicyRAGRetriever(
        persist_dir="./chroma_db/protests",
        collection_name="langchain",
    )
    historical_context = retriever.retrieve_historical_precedents(policy_type=policy_text, k=4)
    financial_context = retriever.retrieve_financial_context(policy_topic=policy_text, k=2)
    demo_context = retriever.retrieve_demographic_context(income_class="lower_middle", policy_topic=policy_text, k=2)

    combined_context = "\n\n".join([
        historical_context.strip(),
        financial_context.strip(),
        demo_context.strip(),
    ]).strip()

    cases = _extract_cases(combined_context, limit=3)
    protest_risk_score = _score_protest_risk(policy_text, combined_context)

    return {
        "rag_context": combined_context,
        "historical_protest_cases": cases,
        "protest_risk_score": protest_risk_score,
        "rag_source": retriever.persist_dir or "unknown",
    }
