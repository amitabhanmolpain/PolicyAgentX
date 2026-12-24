"""
Fast, grounded Server-Sent Events (SSE) streaming controller for real-world Indian policy simulation.

Streamlined to 3 high-signal Groq calls (plus optional concise recommendation):
1. Local semantic ChromaDB RAG retrieval (964 real Indian policy PDF chunks)
2. Parallel Tavily live web searches (economic, government, general, news_conflict)
3. Call 1: 7-parameter real protest & communal-tension risk agent (emits `risk` immediately)
4. Call 2: Policy-specific domain scores (0-100 + rationale), clean domain notes, and
   6-point macro trajectory (GDP % & CPI Inflation % anchored to India's real baseline)
5. Call 3: Grounded 6-section executive report cards (no fake placeholder profits or canned counts)
6. Persists complete record to MongoDB and emits `complete`
"""

from __future__ import annotations

import asyncio
import concurrent.futures
import json
import time
import traceback
from datetime import datetime
from typing import Any, Dict, Generator, List

from flask import Response, stream_with_context

from app.controllers.policy_controllers import (
    NOT_A_POLICY_MESSAGE,
    _build_conflict_alert,
    _default_frontend_sections,
    is_non_india_policy,
    is_non_policy_prompt,
    make_json_serializable,
)
from app.models.db_model import policy_collection
from app.models.policy_input import PolicyInput
from graph.policy_graph import initialize_state
from graph.rag_node import rag_node

# Real India macro baseline anchors (used strictly as reference context for the economist prompt)
INDIA_MACRO_ANCHORS = (
    "India macro reference baseline: GDP ~Rs 300 lakh crore (~$3.7T), FY25 Union Budget ~Rs 48.2 lakh crore, "
    "central tax revenue ~Rs 25.8 lakh crore, population ~143 crore, baseline real GDP growth ~6.5%, "
    "baseline CPI inflation ~4.8%, fiscal deficit ~4.9% of GDP, labor force ~55 crore."
)


def _sse(event_type: str, payload: Dict[str, Any]) -> str:
    data = json.dumps(make_json_serializable({"type": event_type, **payload}), ensure_ascii=False)
    return f"data: {data}\n\n"


def _run_coro(coro):
    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:
        loop = None
    if loop is not None and loop.is_running():
        with concurrent.futures.ThreadPoolExecutor(max_workers=1) as ex:
            return ex.submit(lambda: asyncio.run(coro)).result()
    return asyncio.run(coro)


def _fetch_tavily_parallel(policy_text: str) -> Dict[str, str]:
    from rag.tavily_client import get_cached_web_context

    query_types = ("general", "economic", "government", "news_conflict")
    results: Dict[str, str] = {qt: "" for qt in query_types}

    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        futures = {
            pool.submit(get_cached_web_context, policy_text, qt): qt
            for qt in query_types
        }
        for fut in concurrent.futures.as_completed(futures, timeout=16):
            qt = futures[fut]
            try:
                results[qt] = fut.result() or ""
            except Exception:
                results[qt] = ""
    return results


def _parse_json_object(raw: str) -> Dict[str, Any]:
    if not raw:
        return {}
    text = raw.strip()
    if "```" in text:
        for part in text.split("```"):
            stripped = part.strip()
            if stripped.startswith("json"):
                stripped = stripped[4:].strip()
            if stripped.startswith("{"):
                text = stripped
                break
    try:
        parsed = json.loads(text)
        return parsed if isinstance(parsed, dict) else {}
    except Exception:
        pass
    start = text.find("{")
    end = text.rfind("}")
    if start >= 0 and end > start:
        try:
            parsed = json.loads(text[start : end + 1])
            return parsed if isinstance(parsed, dict) else {}
        except Exception:
            return {}
    return {}


def _clamp_int(val: Any, lo: int = 0, hi: int = 100, default: int = 50) -> int:
    try:
        return max(lo, min(hi, int(round(float(val)))))
    except (ValueError, TypeError):
        return default


def _clamp_float(val: Any, lo: float = -25.0, hi: float = 50.0, default: float = 0.0) -> float:
    try:
        return round(max(lo, min(hi, float(val))), 2)
    except (ValueError, TypeError):
        return default


def _build_macro_prompt(policy_text: str, web_econ: str, web_gov: str, risk_verdict: str) -> str:
    return f"""You are a chief Indian macroeconomist (like RBI / Chief Economic Adviser). Analyze ONLY the exact policy below using real Indian economic math and cause-and-effect.

{INDIA_MACRO_ANCHORS}

POLICY: {policy_text[:2500]}
LIVE_ECONOMIC_CONTEXT: {web_econ[:600]}
LIVE_GOV_CONTEXT: {web_gov[:500]}
PROTEST_RISK_CONTEXT: {risk_verdict}

STRICT REALISM RULES:
- Be honest and brutally realistic. Do NOT default to 50% or rosy growth.
- Extreme/harmful policies (e.g., removing all taxes, printing money, banning key industries, discriminatory bans) MUST show severe negative scores (e.g., government=5-20 if tax base collapses, inflation spiking to 8-20%, GDP contracting or volatile).
- Small/narrow policies (e.g., 1% GST tweak, Rs 20 parking fee) MUST show tiny macro effects (GDP +-0.01% to +-0.05%, inflation +-0.02% to +-0.1%).
- Every single point in trend_forecast MUST reflect realistic economic lag for THIS policy (never a generic straight line).

Return VALID JSON ONLY (no markdown fences):
{{
  "domain_scores": {{
    "economic": {{"score": <0-100>, "rationale": "<max 12 words specific to this policy>"}},
    "social": {{"score": <0-100>, "rationale": "<max 12 words specific to this policy>"}},
    "business": {{"score": <0-100>, "rationale": "<max 12 words specific to this policy>"}},
    "government": {{"score": <0-100>, "rationale": "<max 12 words specific to this policy>"}}
  }},
  "domain_notes": {{
    "economic": [
      {{"label": "GDP effect", "text": "<concrete, quantified, max 16 words>"}},
      {{"label": "Inflation effect", "text": "<concrete, quantified, max 16 words>"}}
    ],
    "social": [
      {{"label": "Households", "text": "<who gains or loses & why, max 16 words>"}},
      {{"label": "Public welfare", "text": "<concrete effect, max 16 words>"}}
    ],
    "business": [
      {{"label": "MSMEs & firms", "text": "<concrete effect, max 16 words>"}},
      {{"label": "Investment", "text": "<concrete effect, max 16 words>"}}
    ],
    "government": [
      {{"label": "Revenue & deficit", "text": "<concrete Rs crore/lakh crore effect, max 16 words>"}},
      {{"label": "Execution", "text": "<concrete legal/admin constraint, max 16 words>"}}
    ]
  }},
  "trend_forecast": [
    {{"period": "M1", "gdp": <real % growth e.g. 6.4>, "inflation": <real % CPI e.g. 4.9>}},
    {{"period": "M3", "gdp": <number>, "inflation": <number>}},
    {{"period": "M6", "gdp": <number>, "inflation": <number>}},
    {{"period": "Y1", "gdp": <number>, "inflation": <number>}},
    {{"period": "Y2", "gdp": <number>, "inflation": <number>}},
    {{"period": "Y3", "gdp": <number>, "inflation": <number>}}
  ]
}}"""


def _build_cards_part_a_prompt(policy_text: str, macro_summary: str, risk_verdict: str, web_general: str) -> str:
    return f"""You are a senior Indian policy analyst writing Part 1 of an executive report for THIS EXACT policy.

{INDIA_MACRO_ANCHORS}

POLICY: {policy_text[:2400]}
MACRO_FINDINGS: {macro_summary[:900]}
PROTEST_ASSESSMENT: {risk_verdict}
WEB_CONTEXT: {web_general[:500]}

STRICT REALISM RULES:
- Ground every rupee estimate in India's real budget/sector size. Scale proportionally to this policy (a small city rule is lakhs/crores; a nationwide tax reform is lakh crores).
- Mark groups losing money, protection, or services as "NEGATIVELY IMPACTED" (not BENEFITED).
- Keep all strings crisp, factual, and specific to this exact policy.

Return VALID JSON ONLY with these exact 3 keys:
{{
  "policy_summary": {{
    "simple_meaning": "<2 clear factual sentences summarizing the exact policy and trade-off>",
    "issuing_ministry": "<actual Indian ministry/body>",
    "implementation_timeline": "<realistic timeline specific to this policy>",
    "total_people_impacted_india": "<realistic estimate with unit, e.g. '14 lakh commuters' or '143 crore citizens'>",
    "confidence_score": <40-92>
  }},
  "affected_groups": {{
    "groups": [
      {{"group_name": "<specific cohort 1>", "population_impact_percent": "<share %>", "estimated_population_count": "<realistic count>", "status": "BENEFITED" | "NEGATIVELY IMPACTED", "reason": "<specific reason>"}},
      {{"group_name": "<specific cohort 2>", "population_impact_percent": "<share %>", "estimated_population_count": "<realistic count>", "status": "BENEFITED" | "NEGATIVELY IMPACTED", "reason": "<specific reason>"}},
      {{"group_name": "<specific cohort 3>", "population_impact_percent": "<share %>", "estimated_population_count": "<realistic count>", "status": "BENEFITED" | "NEGATIVELY IMPACTED", "reason": "<specific reason>"}},
      {{"group_name": "<specific cohort 4>", "population_impact_percent": "<share %>", "estimated_population_count": "<realistic count>", "status": "BENEFITED" | "NEGATIVELY IMPACTED", "reason": "<specific reason>"}}
    ],
    "confidence_score": <40-92>
  }},
  "economic_impact": {{
    "gdp_impact_percent": "<signed delta vs 6.5% baseline, e.g. '-2.1%' or '+0.03%'>",
    "revenue_generated_inr_crores": "<realistic Rs value, use negative or '0 (loss)' if net loss>",
    "required_public_spend_inr": "<realistic annual Rs cost or 'Minimal'>",
    "tax_collection_impact": "<specific impact>",
    "employment_impact_jobs": "<signed realistic estimate>",
    "inflation_risk": "Low" | "Medium" | "High",
    "fiscal_deficit_impact": "<specific % of GDP or Rs impact>",
    "confidence_score": <40-92>
  }}
}}"""


def _build_cards_part_b_prompt(policy_text: str, macro_summary: str, risk_verdict: str, web_general: str) -> str:
    return f"""You are a senior Indian policy analyst writing Part 2 of an executive report for THIS EXACT policy.

{INDIA_MACRO_ANCHORS}

POLICY: {policy_text[:2400]}
MACRO_FINDINGS: {macro_summary[:900]}
PROTEST_ASSESSMENT: {risk_verdict}
WEB_CONTEXT: {web_general[:500]}

STRICT REALISM RULES:
- Label timeline costs/losses honestly as "COST ..." or "LOSS ..." and revenues/gains as "GAIN ..." or "REVENUE ...". NEVER pretend Year 5 or Year 10 becomes profit if the policy loses money.
- Scale rupee estimates proportionally to India's real budget/sector size.
- Keep all strings crisp, factual, and specific to this exact policy.

Return VALID JSON ONLY with these exact 3 keys:
{{
  "timeline": {{
    "year_1": {{"immediate_effect": "<specific>", "adoption_or_growth": "<realistic %>", "inr_crore_estimate": "<COST|LOSS|GAIN|REVENUE> <amount> crores"}},
    "year_2_3": {{"immediate_effect": "<specific>", "adoption_or_growth": "<realistic %>", "inr_crore_estimate": "<COST|LOSS|GAIN|REVENUE> <amount> crores"}},
    "year_5": {{"immediate_effect": "<specific>", "adoption_or_growth": "<realistic %>", "inr_crore_estimate": "<COST|LOSS|GAIN|REVENUE> <amount> crores"}},
    "year_10": {{"immediate_effect": "<specific>", "adoption_or_growth": "<realistic %>", "inr_crore_estimate": "<COST|LOSS|GAIN|REVENUE> <amount> crores"}},
    "confidence_score": <40-90>
  }},
  "global_impact": {{
    "india_global_position": "<specific>",
    "fdi_impact": "<specific>",
    "trade_balance_impact": "<specific>",
    "comparison_usa_china_eu": "<specific>",
    "world_bank_imf_reaction": "<specific>",
    "competitiveness_score_change": "<signed realistic delta>",
    "confidence_score": <35-88>
  }},
  "improvements": {{
    "three_bold_improvements": ["<concrete policy-specific fix 1>", "<concrete fix 2>", "<concrete fix 3>"],
    "lower_protest_risk_modified_version": "<specific modified design>",
    "phased_rollout_recommendation": "<specific pilot states/timeline>",
    "confidence_score": <45-92>
  }}
}}"""


def _format_notes_string(notes_list: List[Dict[str, str]]) -> str:
    lines = []
    for item in notes_list or []:
        if not isinstance(item, dict):
            continue
        lbl = str(item.get("label", "")).strip()
        txt = str(item.get("text", "")).strip()
        if lbl and txt:
            lines.append(f"{lbl}: {txt}")
        elif txt:
            lines.append(txt)
    return "\n".join(lines)


def stream_simulation(data: Dict[str, Any]) -> Response:
    if not data or not str(data.get("text", "")).strip():
        return Response(
            _sse("error", {"message": "Policy text is required"}),
            status=400,
            mimetype="text/event-stream",
        )

    policy_text = str(data.get("text", "")).strip()
    if is_non_policy_prompt(policy_text):
        return Response(
            _sse(
                "error",
                {
                    "message": NOT_A_POLICY_MESSAGE,
                    "error_type": "not_a_policy",
                },
            ),
            status=400,
            mimetype="text/event-stream",
        )

    if is_non_india_policy(policy_text):
        return Response(
            _sse(
                "error",
                {
                    "message": "PolicyAgentX is specifically designed for Indian government policies only. Please enter an India-specific policy."
                },
            ),
            status=400,
            mimetype="text/event-stream",
        )

    def generate_events() -> Generator[str, None, None]:
        t0 = time.time()
        try:
            policy = PolicyInput(text=policy_text, region="India")
            state = initialize_state(policy.text, policy.region)
            frontend_cards: Dict[str, Any] = {}
            warnings: List[str] = []

            # Step 1: Instant local semantic RAG retrieval (964 real Indian policy chunks)
            yield _sse("status", {"step": "rag", "label": "Retrieving real policy precedents...", "progress": 10})
            try:
                rag_out = rag_node(state)
                state.update(rag_out)
            except Exception as exc:
                print(f"[STREAM] RAG error: {exc}")

            # Kick off parallel Tavily live search in background
            tavily_pool = concurrent.futures.ThreadPoolExecutor(max_workers=1)
            tavily_future = tavily_pool.submit(_fetch_tavily_parallel, policy.text)

            yield _sse(
                "rag",
                {
                    "rag_source": str(state.get("rag_source", "")),
                    "rag_context": str(state.get("rag_context", "")),
                    "historical_protest_cases": state.get("historical_protest_cases", []),
                    "baseline_protest_score": int(state.get("protest_risk_score", 3)),
                    "progress": 18,
                    "elapsed_ms": int((time.time() - t0) * 1000),
                },
            )

            try:
                web_contexts = tavily_future.result(timeout=8)
            except Exception:
                web_contexts = {"general": "", "economic": "", "government": "", "news_conflict": ""}
            finally:
                tavily_pool.shutdown(wait=False)

            state["web_contexts"] = web_contexts

            # Step 2: 7-parameter real protest & communal tension risk (emits immediately!)
            yield _sse("status", {"step": "risk", "label": "Evaluating 7-parameter protest & communal risk...", "progress": 28})
            from agents.risk import risk_agent

            risk_data = _run_coro(risk_agent(state, web_context=web_contexts.get("news_conflict", "")))
            state["risk_analysis"] = risk_data

            conflict_score = int(risk_data.get("conflict_risk_score", 50))
            conflict_alert = _build_conflict_alert(
                policy.text,
                conflict_score,
                str(state.get("rag_context", "")),
                state.get("historical_protest_cases", []),
                risk_data,
            )

            protest_card: Dict[str, Any] = {
                "risk_score_1_to_10": risk_data.get("protest_risk_score", max(1, min(10, round(conflict_score / 10) or 1))),
                "will_protest_occur": bool(risk_data.get("will_protest_occur", False)),
                "protest_probability": int(risk_data.get("protest_probability", conflict_score)),
                "verdict": str(risk_data.get("verdict", "")),
                "direction": str(risk_data.get("direction", "mixed")),
                "parameter_breakdown": risk_data.get("parameter_breakdown", []),
                "key_triggers": risk_data.get("key_triggers", []),
                "deescalation_steps": risk_data.get("deescalation_steps", []),
                "likely_protesting_groups": risk_data.get("affected_groups", []),
                "high_risk_states_cities": risk_data.get("hotspot_states", []),
                "historical_similar_protests": state.get("historical_protest_cases", [])[:3],
                "confidence_score": 82,
            }
            frontend_cards["protest_risk"] = protest_card

            yield _sse(
                "risk",
                {
                    "risk": risk_data,
                    "protest_risk_score": conflict_score,
                    "will_protest_occur": bool(risk_data.get("will_protest_occur", False)),
                    "protest_probability": int(risk_data.get("protest_probability", conflict_score)),
                    "protest_verdict": str(risk_data.get("verdict", "")),
                    "protest_parameters": risk_data.get("parameter_breakdown", []),
                    "is_alert": conflict_alert.get("conflict_alert", False),
                    "conflict_alert": conflict_alert.get("conflict_alert", False),
                    "conflict_risk_level": conflict_alert.get("conflict_risk_level", "low"),
                    "conflict_alert_message": conflict_alert.get("conflict_alert_message", ""),
                    "protest_risk": str(risk_data.get("protest_likelihood", "LOW")),
                    "section_key": "protest_risk",
                    "section_data": protest_card,
                    "progress": 40,
                    "elapsed_ms": int((time.time() - t0) * 1000),
                },
            )

            # Step 3: Policy-specific macro scores, clean notes, and REAL 6-point trajectory
            yield _sse("status", {"step": "macro", "label": "Modeling macroeconomic impact & trajectory...", "progress": 52})
            from rag.groq_client import generate, response_text

            risk_verdict_str = f"{risk_data.get('verdict', '')} (score {conflict_score}/100, direction={risk_data.get('direction', 'mixed')})"
            macro_raw = response_text(
                generate(
                    _build_macro_prompt(
                        policy.text,
                        web_contexts.get("economic", ""),
                        web_contexts.get("government", ""),
                        risk_verdict_str,
                    ),
                    model="openai/gpt-oss-120b",
                    temperature=0.2,
                    max_tokens=1600,
                    json_mode=True,
                )
            )
            macro_parsed = _parse_json_object(macro_raw)
            if not macro_parsed:
                warnings.append("Macroeconomic forecast timed out or hit rate limit — retry for complete curves.")

            raw_scores = macro_parsed.get("domain_scores") if isinstance(macro_parsed.get("domain_scores"), dict) else {}
            domain_scores: Dict[str, Dict[str, Any]] = {}
            for dk in ("economic", "social", "business", "government"):
                entry = raw_scores.get(dk)
                if isinstance(entry, dict) and "score" in entry:
                    domain_scores[dk] = {
                        "score": _clamp_int(entry.get("score"), 0, 100, 50),
                        "rationale": str(entry.get("rationale", "")).strip(),
                    }
                elif isinstance(entry, (int, float)):
                    domain_scores[dk] = {"score": _clamp_int(entry, 0, 100, 50), "rationale": ""}

            raw_notes = macro_parsed.get("domain_notes") if isinstance(macro_parsed.get("domain_notes"), dict) else {}
            domain_notes: Dict[str, List[Dict[str, str]]] = {}
            for dk in ("economic", "social", "business", "government"):
                items = raw_notes.get(dk)
                cleaned: List[Dict[str, str]] = []
                if isinstance(items, list):
                    for it in items:
                        if isinstance(it, dict) and str(it.get("text", "")).strip():
                            cleaned.append(
                                {
                                    "label": str(it.get("label", dk.title())).strip(),
                                    "text": str(it.get("text", "")).strip(),
                                }
                            )
                domain_notes[dk] = cleaned

            raw_trend = macro_parsed.get("trend_forecast")
            trend_forecast: List[Dict[str, Any]] = []
            if isinstance(raw_trend, list):
                for pt in raw_trend:
                    if isinstance(pt, dict) and ("gdp" in pt or "inflation" in pt):
                        trend_forecast.append(
                            {
                                "period": str(pt.get("period", "")).strip() or f"P{len(trend_forecast) + 1}",
                                "gdp": _clamp_float(pt.get("gdp"), -25.0, 25.0, 6.5),
                                "inflation": _clamp_float(pt.get("inflation"), -5.0, 50.0, 4.8),
                            }
                        )

            econ_str = _format_notes_string(domain_notes.get("economic", []))
            soc_str = _format_notes_string(domain_notes.get("social", []))
            biz_str = _format_notes_string(domain_notes.get("business", []))
            gov_str = _format_notes_string(domain_notes.get("government", []))

            yield _sse(
                "macro",
                {
                    "domain_scores": domain_scores,
                    "domain_notes": domain_notes,
                    "trend_forecast": trend_forecast,
                    "economic_impact": econ_str,
                    "social_impact": soc_str,
                    "business_impact": biz_str,
                    "government_impact": gov_str,
                    "progress": 70,
                    "elapsed_ms": int((time.time() - t0) * 1000),
                },
            )

            # Step 4a: First 3 executive report cards (streamed immediately once complete)
            yield _sse("status", {"step": "cards_a", "label": "Generating summary, economic & group impact cards...", "progress": 76})
            macro_summary = (
                f"Scores: {json.dumps(domain_scores, ensure_ascii=False)}\n"
                f"Economic: {econ_str}\nSocial: {soc_str}\nBusiness: {biz_str}\nGovernment: {gov_str}"
            )
            neutral_fallback = _default_frontend_sections(policy.text)
            merged_cards: Dict[str, Any] = {"protest_risk": protest_card}

            part_a_raw = response_text(
                generate(
                    _build_cards_part_a_prompt(
                        policy.text,
                        macro_summary,
                        risk_verdict_str,
                        web_contexts.get("general", ""),
                    ),
                    model="openai/gpt-oss-120b",
                    temperature=0.2,
                    max_tokens=2000,
                    json_mode=True,
                )
            )
            parsed_part_a = _parse_json_object(part_a_raw)
            if not parsed_part_a:
                warnings.append("Summary/economic cards hit rate limit or failed parsing — showing unestimated fields.")

            for idx, key in enumerate(("policy_summary", "economic_impact", "affected_groups")):
                sec = parsed_part_a.get(key)
                if isinstance(sec, dict) and sec:
                    merged_cards[key] = sec
                else:
                    merged_cards[key] = neutral_fallback.get(key, {})
                frontend_cards[key] = merged_cards[key]
                yield _sse(
                    "section",
                    {
                        "section_key": key,
                        "section_data": merged_cards[key],
                        "progress": 80 + idx * 3,
                        "elapsed_ms": int((time.time() - t0) * 1000),
                    },
                )

            # Step 4b: Remaining 3 executive report cards (separate call — zero truncation!)
            yield _sse("status", {"step": "cards_b", "label": "Generating timeline, global standing & improvements...", "progress": 89})
            part_b_raw = response_text(
                generate(
                    _build_cards_part_b_prompt(
                        policy.text,
                        macro_summary,
                        risk_verdict_str,
                        web_contexts.get("general", ""),
                    ),
                    model="openai/gpt-oss-120b",
                    temperature=0.2,
                    max_tokens=2000,
                    json_mode=True,
                )
            )
            parsed_part_b = _parse_json_object(part_b_raw)
            if not parsed_part_b:
                warnings.append("Timeline/global/improvement cards hit rate limit or failed parsing — showing unestimated fields.")

            for idx, key in enumerate(("timeline", "global_impact", "improvements")):
                sec = parsed_part_b.get(key)
                if isinstance(sec, dict) and sec:
                    merged_cards[key] = sec
                else:
                    merged_cards[key] = neutral_fallback.get(key, {})
                frontend_cards[key] = merged_cards[key]
                yield _sse(
                    "section",
                    {
                        "section_key": key,
                        "section_data": merged_cards[key],
                        "progress": 92 + idx * 2,
                        "elapsed_ms": int((time.time() - t0) * 1000),
                    },
                )

            rec_section = merged_cards.get("improvements", {}) if isinstance(merged_cards.get("improvements"), dict) else {}
            final_result = {
                "policy_text": policy.text,
                "region": policy.region,
                "timestamp": datetime.now().isoformat(),
                "domain_scores": domain_scores,
                "domain_notes": domain_notes,
                "trend_forecast": trend_forecast,
                "warnings": warnings,
                "frontend_cards": merged_cards,
                "policy_summary": merged_cards.get("policy_summary", {}),
                "affected_groups_section": merged_cards.get("affected_groups", {}),
                "economic_impact_section": merged_cards.get("economic_impact", {}),
                "timeline": merged_cards.get("timeline", {}),
                "global_impact": merged_cards.get("global_impact", {}),
                "protest_risk_section": protest_card,
                "improvements": rec_section,
                "rag_source": str(state.get("rag_source", "")),
                "rag_context": str(state.get("rag_context", "")),
                "historical_protest_cases": state.get("historical_protest_cases", []),
                "protest_risk_score": conflict_score,
                "will_protest_occur": bool(risk_data.get("will_protest_occur", False)),
                "protest_probability": int(risk_data.get("protest_probability", conflict_score)),
                "protest_verdict": str(risk_data.get("verdict", "")),
                "protest_parameters": risk_data.get("parameter_breakdown", []),
                **conflict_alert,
                "is_alert": conflict_alert.get("conflict_alert", False),
                "risk": risk_data,
                "conflict_alert": conflict_alert.get("conflict_alert", False),
                "economic_impact": econ_str,
                "social_impact": soc_str,
                "business_impact": biz_str,
                "government_impact": gov_str,
                "protest_risk": str(risk_data.get("protest_likelihood", "LOW")),
                "affected_groups": str(risk_data.get("affected_groups", "")),
                "public_reaction": str(risk_data.get("public_reaction", "")),
                "risk_confidence": f"{merged_cards.get('policy_summary', {}).get('confidence_score', 75)}%",
                "explanation": str(risk_data.get("reasoning", "")),
                "recommendation": str(rec_section.get("lower_protest_risk_modified_version", "")),
            }
            final_result = make_json_serializable(final_result)

            try:
                policy_collection.insert_one(final_result.copy())
            except Exception as db_err:
                print(f"[STREAM] Database save error: {db_err}")

            yield _sse(
                "complete",
                {
                    "result": final_result,
                    "progress": 100,
                    "elapsed_ms": int((time.time() - t0) * 1000),
                },
            )
        except Exception as e:
            print(f"[STREAM] Fatal error: {traceback.format_exc()}")
            yield _sse("error", {"message": f"Simulation failed: {str(e)}"})

    return Response(
        stream_with_context(generate_events()),
        mimetype="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
            "Connection": "keep-alive",
        },
    )
