from rag.groq_client import generate_async, response_text


async def social_agent(state: dict, web_context: str = "") -> dict:
    """
    Analyze social impact of policy on different Indian population segments
    
    Args:
        state: Policy state with policy_text and region
        web_context: Optional Web context from search APIs
    
    Returns:
        Dictionary with social impact analysis
    """
    policy_text = state.get("policy_text", "")
    region = state.get("region", "India")
    rag_context = state.get("rag_context", "")[:1400]
    
    if not web_context:
        web_context = state.get("web_contexts", {}).get("news_conflict", "")
    if not web_context:
        try:
            from rag.tavily_client import get_cached_web_context_async
            web_context = await get_cached_web_context_async(policy_text, "news_conflict")
        except Exception:
            web_context = ""

    prompt = f"""Answer in 8 words MAXIMUM per line. Use simple words.

Policy: {policy_text}

Historical Protest Context (India):
{rag_context}

Current News & Public Unrest Context (Tavily):
{web_context}

Answer using EXACTLY these 3 labeled lines (do not omit labels):
MIDDLE_CLASS_IMPACT: <max 8 words>
LOWER_INCOME_IMPACT: <max 8 words>
LIFESTYLE_CHANGES: <max 8 words>"""

    response = response_text(await generate_async(prompt, temperature=0.3, max_tokens=150))

    middle = _extract_section(response, "MIDDLE_CLASS_IMPACT")
    lower = _extract_section(response, "LOWER_INCOME_IMPACT")
    lifestyle = _extract_section(response, "LIFESTYLE_CHANGES")

    # Fallback: if model omitted labels and returned 3 plain lines, map them positionally
    if not (middle or lower or lifestyle):
        lines = [ln.strip("-•* \t") for ln in (response or "").splitlines() if ln.strip()]
        if len(lines) >= 1:
            middle = lines[0]
        if len(lines) >= 2:
            lower = lines[1]
        if len(lines) >= 3:
            lifestyle = lines[2]

    result = {
        "social_analysis": response,
        "middle_class_impact": middle,
        "lower_income_impact": lower,
        "lifestyle_changes": lifestyle,
    }
    
    return result


def _extract_section(text: str, section: str) -> str:
    """Extract a section from response text"""
    try:
        start = text.find(f"{section}:")
        if start == -1:
            return ""
        start += len(f"{section}:")
        end = text.find("\n", start)
        if end == -1:
            end = len(text)
        return text[start:end].strip()
    except Exception:
        return ""
