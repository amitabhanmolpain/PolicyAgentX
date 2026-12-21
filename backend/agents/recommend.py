from rag.groq_client import generate_async, response_text


async def recommend_policy(state: dict, web_context: str = "") -> dict:
    """
    Generate optimized policy recommendations based on analysis
    
    Args:
        state: Policy state with policy_text and region
        web_context: Optional Web context from search APIs
    
    Returns:
        Dictionary with policy recommendations
    """
    policy_text = state.get("policy_text", "")
    region = state.get("region", "India")
    rag_context = state.get("rag_context", "")[:1800]
    historical_cases = state.get("historical_protest_cases", [])
    
    if not web_context:
        web_context = state.get("web_contexts", {}).get("general", "")
    if not web_context:
        try:
            from rag.tavily_client import get_cached_web_context_async
            web_context = await get_cached_web_context_async(policy_text, "general")
        except Exception:
            web_context = ""
            
    prompt = f"""⚠️ IMPORTANT: This analysis is STRICTLY FOR INDIAN GOVERNMENT POLICIES ONLY.

You are a senior policy advisor to the Indian government with expertise exclusively in Indian socio-economic policy design.

Original Policy: {policy_text}
Analysis Region: India (NOT any other country - provide recommendations ONLY for India)

Historical Protest Context from RAG:
{rag_context}

Historical Protest Cases:
{historical_cases}

Reference to Best Practices/Case Studies (Tavily):
{web_context}

Based on this Indian policy, provide concise, concrete recommendations for the Indian government (max 100 words per section so all 3 sections complete cleanly):

1. OPTIMIZED_POLICY: Modified Indian policy with specific percentages, exemptions, or targeting.
2. WHY_BETTER: Key economic, social, fiscal, and protest-risk advantages for India.
3. IMPLEMENTATION: Phased rollout timeline, pilot Indian states, support mechanisms, and communication plan.

Format strictly with these exact labels:
OPTIMIZED_POLICY: <concise proposal>
WHY_BETTER: <concise comparative benefits>
IMPLEMENTATION: <concise rollout plan>"""

    response = response_text(await generate_async(prompt, temperature=0.5, max_tokens=650))
    
    result = {
        "recommendation_analysis": response,
        "optimized_policy": _extract_section(response, "OPTIMIZED_POLICY"),
        "why_better": _extract_section(response, "WHY_BETTER"),
        "implementation_strategy": _extract_section(response, "IMPLEMENTATION"),
    }
    
    return result


def _extract_section(text: str, section: str) -> str:
    """Extract a (possibly multi-line) section from response text, ignoring markdown markers."""
    import re
    if not text:
        return ""
    try:
        headers = ["OPTIMIZED_POLICY", "WHY_BETTER", "IMPLEMENTATION"]
        pattern = re.compile(rf"(?:^|\n)[\s#*_-]*{re.escape(section)}[\s*]*:\s*", re.IGNORECASE)
        match = pattern.search(text)
        if not match:
            return ""
        start = match.end()
        other_headers = [h for h in headers if h != section]
        next_pattern = re.compile(
            r"(?:^|\n)[\s#*_-]*(?:" + "|".join(re.escape(h) for h in other_headers) + r")[\s*]*:",
            re.IGNORECASE,
        )
        next_match = next_pattern.search(text, start)
        end = next_match.start() if next_match else len(text)
        return text[start:end].strip()
    except Exception:
        return ""
