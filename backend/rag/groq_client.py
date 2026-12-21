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

def generate(
    prompt: str, 
    model: str = "qwen/qwen3.8-27b", 
    temperature: float = None, 
    max_tokens: int = None
) -> str:
    """
    Synchronously generate content from the Groq API with caching.
    """
    import time
    
    prompt_hash = get_prompt_hash(prompt)
    cache_key = (prompt_hash, model)
    
    if cache_key in _groq_cache:
        logger.info(f"Groq Cache Hit for model: {model}")
        return _groq_cache[cache_key]
        
    max_tokens_cap = int(os.getenv("GROQ_MAX_TOKENS_CAP", "900"))
    effective_max_tokens = min(max_tokens if max_tokens is not None else 800, max_tokens_cap)

    retries = 3
    delay = 1.5

    for attempt in range(retries):
        try:
            client = get_groq_client()
            logger.info(f"Calling Groq API (Sync) with model: {model} (Attempt {attempt+1}/{retries})")

            kwargs = {"max_tokens": effective_max_tokens}
            if temperature is not None:
                kwargs["temperature"] = temperature

            response = client.chat.completions.create(
                model=model,
                messages=[{"role": "user", "content": prompt}],
                **kwargs
            )
            result = response.choices[0].message.content or ""
            _groq_cache[cache_key] = result
            return result

        except Exception as e:
            err_str = str(e).lower()
            if hasattr(e, 'status_code') and e.status_code in (400, 401, 403, 404, 413):
                logger.error(f"Groq API call failed with unrecoverable error ({e.status_code}): {e}")
                return ""
            if "output tokens per minute" in err_str or "reduce max_tokens" in err_str:
                if attempt < retries - 1 and effective_max_tokens > 350:
                    effective_max_tokens = max(350, effective_max_tokens // 2)
                    logger.warning(f"Groq OTPM cap hit; retrying with max_tokens={effective_max_tokens}...")
                    time.sleep(delay)
                    continue
                logger.error(f"Groq OTPM limit exceeded even with reduced max_tokens: {e}")
                return ""
            if attempt < retries - 1:
                logger.warning(f"Groq API call failed. Retrying in {delay:.1f}s... (Attempt {attempt+1}/{retries}). Error: {e}")
                time.sleep(delay)
                delay *= 2.0
                continue
            logger.error(f"Groq API call failed: {e}", exc_info=True)
            return ""
            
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
