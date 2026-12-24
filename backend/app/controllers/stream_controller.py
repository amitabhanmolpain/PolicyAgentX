"""
Fast Server-Sent Events (SSE) streaming controller for policy simulation.

Eliminates duplicate pipeline execution by running ONE streamlined pass:
1. Local semantic RAG retrieval (instant)
2. Parallel Tavily web context fetches (4x faster than sequential)
3. Economic -> Social -> Business -> Government -> Risk (7-param) -> Recommendation,
   streaming EACH result immediately as it completes
4. Single focused deep-cards JSON call, streaming each card section one by one
5. Persists final complete record to MongoDB and emits `complete`
"""

from __future__ import annotations

import asyncio
import concurrent.futures
import json
import time
import traceback
from datetime import datetime
from typing import Any, Dict, Generator

from flask import Response, stream_with_context

from app.controllers.policy_controllers import (
    _build_conflict_alert,
    _default_frontend_sections,
    _merge_frontend_sections,
    is_non_india_policy,
    make_json_serializable,
)
from app.models.db_model import policy_collection
from app.models.policy_input import PolicyInput
from graph.policy_graph import initialize_state
from graph.rag_node import rag_node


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
        for fut in concurrent.futures.as_completed(futures, timeout=18):
            qt = futures[fut]
            try:
                results[qt] = fut.result() or ""
            except Exception:
                results[qt] = ""
    return results


def _build_cards_prompt(policy_text: str, state_summary: str) -> str:
    return f"""You are an Indian policy analyst. Produce concise, plain-English JSON ONLY (no markdown fences) for this Indian policy using the agent findings below.

POLICY: {policy_text[:2500]}

AGENT FINDINGS:
{state_summary[:2200]}

Return VALID JSON ONLY with these exact 6 keys (protest_risk is computed separately):
{{
  "policy_summary": {{
    "simple_meaning": "2 short sentences explaining the policy",
    "issuing_ministry": "relevant Indian ministry",
    "implementation_timeline": "realistic phased timeline",
    "total_people_impacted_india": "dynamic estimate with unit (e.g. 2.5 crore people)",
    "confidence_score": 80
  }},
  "affected_groups": {{
    "groups": [
      {{"group_name": "...", "population_impact_percent": "25%", "estimated_population_count": "...", "status": "BENEFITED or OPPRESSED", "reason": "short reason"}}
    ],
    "confidence_score": 78
  }},
  "economic_impact": {{
    "gdp_impact_percent": "+0.2%",
    "revenue_generated_inr_crores": "1200 crores",
    "required_public_spend_inr": "3000 crores",
    "tax_collection_impact": "short phrase",
    "employment_impact_jobs": "+40,000 jobs",
    "inflation_risk": "Low or Medium or High",
    "fiscal_deficit_impact": "short phrase",
    "confidence_score": 75
  }},
  "timeline": {{
    "year_1": {{"immediate_effect": "short", "adoption_or_growth": "25%", "inr_crore_estimate": "SPEND 800 crores"}},
    "year_2_3": {{"immediate_effect": "short", "adoption_or_growth": "55%", "inr_crore_estimate": "SPEND 1800 crores"}},
    "year_5": {{"immediate_effect": "short", "adoption_or_growth": "80%", "inr_crore_estimate": "GENERATE 2200 crores"}},
    "year_10": {{"immediate_effect": "short", "adoption_or_growth": "92%", "inr_crore_estimate": "GENERATE 4500 crores"}},
    "confidence_score": 72
  }},
  "global_impact": {{
    "india_global_position": "short phrase",
    "fdi_impact": "short phrase",
    "trade_balance_impact": "short phrase",
    "comparison_usa_china_eu": "short phrase",
    "world_bank_imf_reaction": "short phrase",
    "competitiveness_score_change": "+0.3 points",
    "confidence_score": 68
  }},
  "improvements": {{
    "three_bold_improvements": ["concise improvement 1", "concise improvement 2", "concise improvement 3"],
    "lower_protest_risk_modified_version": "1 short sentence",
    "phased_rollout_recommendation": "1 short sentence",
    "confidence_score": 82
  }}
}}"""


def _parse_json_object(raw: str) -> Dict[str, Any]:
    if not raw:
        return {}
    text = raw.strip()
    if "```" in text:
        parts = text.split("```")
        for p in parts:
            stripped = p.strip()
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


def stream_simulation(data: Dict[str, Any]) -> Response:
    if not data or not str(data.get("text", "")).strip():
        return Response(
            _sse("error", {"message": "Policy text is required"}),
            status=400,
            mimetype="text/event-stream",
        )

    policy_text = str(data.get("text", "")).strip()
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
            fallback_sections = _default_frontend_sections(policy.text)
            frontend_cards: Dict[str, Any] = {}

            # Step 1: Immediate start + local RAG retrieval (fast!)
            yield _sse("status", {"step": "rag", "label": "Retrieving historical policy precedents...", "progress": 10})
            try:
                rag_out = rag_node(state)
                state.update(rag_out)
            except Exception as exc:
                print(f"[STREAM] RAG error: {exc}")

            # Start parallel Tavily fetches in background while agents warm up
            tavily_pool = concurrent.futures.ThreadPoolExecutor(max_workers=1)
            tavily_future = tavily_pool.submit(_fetch_tavily_parallel, policy.text)

            yield _sse(
                "rag",
                {
                    "rag_source": str(state.get("rag_source", "")),
                    "rag_context": str(state.get("rag_context", "")),
                    "historical_protest_cases": state.get("historical_protest_cases", []),
                    "baseline_protest_score": int(state.get("protest_risk_score", 3)),
                    "progress": 20,
                    "elapsed_ms": int((time.time() - t0) * 1000),
                },
            )

            # Wait briefly for parallel Tavily contexts (capped so UI never stalls!)
            try:
                web_contexts = tavily_future.result(timeout=8)
            except Exception:
                web_contexts = {"general": "", "economic": "", "government": "", "news_conflict": ""}
            finally:
                tavily_pool.shutdown(wait=False)

            state["web_contexts"] = web_contexts

            # Step 2: Run risk FIRST so protest/communal-tension alert appears immediately!
            yield _sse("status", {"step": "risk", "label": "Evaluating 7-parameter protest & communal tension risk...", "progress": 30})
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

            protest_card = dict(fallback_sections.get("protest_risk", {}))
            protest_card["risk_score_1_to_10"] = risk_data.get("protest_risk_score", max(1, min(10, round(conflict_score / 10) or 1)))
            protest_card["will_protest_occur"] = bool(risk_data.get("will_protest_occur", False))
            protest_card["protest_probability"] = int(risk_data.get("protest_probability", conflict_score))
            protest_card["verdict"] = str(risk_data.get("verdict", ""))
            protest_card["direction"] = str(risk_data.get("direction", "mixed"))
            protest_card["parameter_breakdown"] = risk_data.get("parameter_breakdown", [])
            protest_card["key_triggers"] = risk_data.get("key_triggers", [])
            protest_card["deescalation_steps"] = risk_data.get("deescalation_steps", [])
            if risk_data.get("affected_groups"):
                protest_card["likely_protesting_groups"] = risk_data["affected_groups"]
            if risk_data.get("hotspot_states"):
                protest_card["high_risk_states_cities"] = risk_data["hotspot_states"]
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
                    "progress": 42,
                    "elapsed_ms": int((time.time() - t0) * 1000),
                },
            )

            # Step 3: Stream each domain agent one by one as soon as it finishes
            from agents.economic import economic_agent
            from agents.social import social_agent
            from agents.business import business_agent
            from agents.government import government_agent
            from agents.recommend import recommend_policy

            domain_steps = [
                ("economic", "Modeling economic impact...", economic_agent, "economic", "economic_analysis", "economic_impact", 52),
                ("social", "Analyzing social impact...", social_agent, "news_conflict", "social_analysis", "social_impact", 62),
                ("business", "Evaluating business & industry impact...", business_agent, "general", "business_analysis", "business_impact", 70),
                ("government", "Assessing government & fiscal impact...", government_agent, "government", "government_analysis", "government_impact", 78),
            ]

            for step_key, label, fn, web_key, state_key, out_field, pct in domain_steps:
                yield _sse("status", {"step": step_key, "label": label, "progress": pct - 4})
                try:
                    agent_res = _run_coro(fn(state, web_context=web_contexts.get(web_key, "")))
                except Exception as exc:
                    print(f"[STREAM] {step_key} agent error: {exc}")
                    agent_res = {}
                state[state_key] = agent_res
                text_val = str(agent_res.get(state_key, "")).strip()
                yield _sse(
                    "domain",
                    {
                        "domain": step_key,
                        "field": out_field,
                        "text": text_val,
                        "details": agent_res,
                        "progress": pct,
                        "elapsed_ms": int((time.time() - t0) * 1000),
                    },
                )

            # Step 4: Stream recommendation
            yield _sse("status", {"step": "recommendation", "label": "Generating policy recommendations...", "progress": 82})
            try:
                rec_data = _run_coro(recommend_policy(state, web_context=web_contexts.get("general", "")))
            except Exception as exc:
                print(f"[STREAM] recommendation error: {exc}")
                rec_data = {}
            state["recommendation"] = rec_data
            yield _sse(
                "recommendation",
                {
                    "explanation": str(rec_data.get("recommendation_analysis", "")),
                    "recommendation": str(rec_data.get("optimized_policy", "")),
                    "progress": 88,
                    "elapsed_ms": int((time.time() - t0) * 1000),
                },
            )

            # Step 5: Single focused JSON call for the remaining 6 structured report cards
            yield _sse("status", {"step": "cards", "label": "Building executive report sections...", "progress": 90})
            from rag.groq_client import generate, response_text

            summary_blob = (
                f"Economic: {state.get('economic_analysis', {}).get('economic_analysis', '')}\n"
                f"Social: {state.get('social_analysis', {}).get('social_analysis', '')}\n"
                f"Business: {state.get('business_analysis', {}).get('business_analysis', '')}\n"
                f"Government: {state.get('government_analysis', {}).get('government_analysis', '')}\n"
                f"Risk: {risk_data.get('verdict', '')} ({conflict_score}/100)\n"
                f"Recommendation: {rec_data.get('optimized_policy', '')[:500]}"
            )
            raw_cards = response_text(generate(_build_cards_prompt(policy.text, summary_blob), temperature=0.25, max_tokens=850))
            parsed_cards = _parse_json_object(raw_cards)
            merged_cards = _merge_frontend_sections(parsed_cards, fallback_sections)
            merged_cards["protest_risk"] = protest_card  # Keep real 7-parameter protest card!

            # Stream each structured card one by one for crisp progressive rendering
            order = ("policy_summary", "economic_impact", "affected_groups", "timeline", "global_impact", "improvements")
            for idx, key in enumerate(order):
                frontend_cards[key] = merged_cards.get(key, fallback_sections.get(key, {}))
                yield _sse(
                    "section",
                    {
                        "section_key": key,
                        "section_data": frontend_cards[key],
                        "progress": 91 + idx,
                        "elapsed_ms": int((time.time() - t0) * 1000),
                    },
                )

            # Assemble final complete record & persist to MongoDB
            final_result = {
                "policy_text": policy.text,
                "region": policy.region,
                "timestamp": datetime.now().isoformat(),
                "frontend_cards": merged_cards,
                "policy_summary": merged_cards.get("policy_summary", {}),
                "affected_groups_section": merged_cards.get("affected_groups", {}),
                "economic_impact_section": merged_cards.get("economic_impact", {}),
                "timeline": merged_cards.get("timeline", {}),
                "global_impact": merged_cards.get("global_impact", {}),
                "protest_risk_section": merged_cards.get("protest_risk", {}),
                "improvements": merged_cards.get("improvements", {}),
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
                "economic_impact": str(state.get("economic_analysis", {}).get("economic_analysis", "")),
                "social_impact": str(state.get("social_analysis", {}).get("social_analysis", "")),
                "business_impact": str(state.get("business_analysis", {}).get("business_analysis", "")),
                "government_impact": str(state.get("government_analysis", {}).get("government_analysis", "")),
                "protest_risk": str(risk_data.get("protest_likelihood", "LOW")),
                "affected_groups": str(risk_data.get("affected_groups", "")),
                "public_reaction": str(risk_data.get("public_reaction", "")),
                "risk_confidence": str(risk_data.get("confidence_score", "75%")),
                "explanation": str(rec_data.get("recommendation_analysis", "")),
                "recommendation": str(rec_data.get("optimized_policy", "")),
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
