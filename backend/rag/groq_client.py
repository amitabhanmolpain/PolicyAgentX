import os
import logging
import hashlib
from typing import Dict, Tuple
from dotenv import load_dotenv
from groq import Groq

load_dotenv()

logger = logging.getLogger(__name__)

# Singleton client instance
_groq_client = None

# In-memory cache for Groq completions
# Key is tuple: (prompt_hash, model_name)
_groq_cache: Dict[Tuple[str, str], str] = {}

def get_groq_client() -> Groq:
    """
    Retrieve or initialize the singleton Groq API client.
    First checks GROQ_API_KEY, raises ValueError if missing.
    """
    global _groq_client
    if _groq_client is not None:
        return _groq_client
        
    api_key = os.getenv("GROQ_API_KEY")
        
    if not api_key:
        raise ValueError(
            "GROQ_API_KEY environment variable is missing. "
            "Please configure it in backend/.env."
        )
        
    _groq_client = Groq(api_key=api_key)
    logger.info("Groq API Client initialized successfully.")
    return _groq_client

def get_prompt_hash(prompt: str) -> str:
    """Generate a stable SHA256 hash for prompt strings."""
    return hashlib.sha256(prompt.strip().encode("utf-8")).hexdigest()

FALLBACK_MODELS = [
    "qwen/qwen3.8-27b",
    "openai/gpt-oss-120b",
    "openai/gpt-oss-20b",
]


def _call_model_once(client: Groq, model: str, prompt: str, temperature, max_tokens: int) -> str:
    kwargs = {"max_tokens": max_tokens}
    if temperature is not None:
        kwargs["temperature"] = temperature
    # For reasoning models (gpt-oss-*), use low reasoning effort so JSON returns fast & untruncated
    if "gpt-oss" in model:
        kwargs["reasoning_effort"] = "low"
        kwargs["max_tokens"] = max(max_tokens, 1400)

    response = client.chat.completions.create(
        model=model,
        messages=[{"role": "user", "content": prompt}],
        **kwargs,
    )
    return response.choices[0].message.content or ""


def generate(
    prompt: str, 
    model: str = "qwen/qwen3.8-27b", 
    temperature: float = None, 
    max_tokens: int = None
) -> str:
    """
    Synchronously generate content from the Groq API with caching and
    automatic cross-model failover on 429 rate-limit / OTPM errors.
    """
    import time

    prompt_hash = get_prompt_hash(prompt)
    cache_key = (prompt_hash, model)

    if cache_key in _groq_cache:
        logger.info(f"Groq Cache Hit for model: {model}")
        return _groq_cache[cache_key]

    max_tokens_cap = int(os.getenv("GROQ_MAX_TOKENS_CAP", "900"))
    effective_max_tokens = min(max_tokens if max_tokens is not None else 800, max_tokens_cap)

    # Try requested model first, then distinct fallback model buckets
    model_queue = [model] + [m for m in FALLBACK_MODELS if m != model]

    for active_model in model_queue:
        try:
            client = get_groq_client()
            logger.info(f"Calling Groq API with model: {active_model}")
            result = _call_model_once(client, active_model, prompt, temperature, effective_max_tokens)
            if result.strip():
                _groq_cache[cache_key] = result
                return result
        except Exception as e:
            err_str = str(e).lower()
            if hasattr(e, "status_code") and e.status_code in (400, 401, 403, 404, 413):
                logger.error(f"Groq unrecoverable error on {active_model} ({e.status_code}): {e}")
                continue
            if "429" in err_str or "rate_limit" in err_str or "output tokens per minute" in err_str:
                logger.warning(f"Groq rate limit on {active_model}; failing over to next model...")
                time.sleep(0.4)
                continue
            logger.warning(f"Groq error on {active_model}: {e}; trying fallback model...")
            time.sleep(0.6)

    logger.error("All Groq models failed for this prompt.")
    return ""

async def generate_async(
    prompt: str, 
    model: str = "qwen/qwen3.8-27b", 
    temperature: float = None, 
    max_tokens: int = None
) -> str:
    """
    Asynchronously generate content from the Groq API with caching.
    Non-blocking, using asyncio.to_thread to run sync generation in background thread.
    """
    import asyncio
    return await asyncio.to_thread(generate, prompt, model, temperature, max_tokens)

def response_text(response) -> str:
    """Normalize a Groq response (string or error dict) into plain text."""
    if isinstance(response, dict):
        return response.get("error", "")
    return response or ""


def clear_groq_cache():
    """Clear the in-memory Groq response cache."""
    global _groq_cache
    _groq_cache.clear()
    logger.info("Groq response cache cleared.")
