from __future__ import annotations

import os
import threading
from dataclasses import dataclass
from typing import Any, Dict, List, Tuple

import numpy as np
from chromadb import PersistentClient
from sklearn.feature_extraction.text import HashingVectorizer

# Process-wide cached semantic embedder (loads once in memory)
_EMBEDDER_LOCK = threading.Lock()
_SEMANTIC_MODEL = None
_SEMANTIC_MODEL_FAILED = False


def _get_semantic_model(model_name: str = "all-MiniLM-L6-v2"):
    global _SEMANTIC_MODEL, _SEMANTIC_MODEL_FAILED
    if _SEMANTIC_MODEL is not None:
        return _SEMANTIC_MODEL
    if _SEMANTIC_MODEL_FAILED:
        return None
    with _EMBEDDER_LOCK:
        if _SEMANTIC_MODEL is not None:
            return _SEMANTIC_MODEL
        try:
            from sentence_transformers import SentenceTransformer
            _SEMANTIC_MODEL = SentenceTransformer(model_name)
            return _SEMANTIC_MODEL
        except Exception:
            _SEMANTIC_MODEL_FAILED = True
            return None


class HashingEmbeddings:
    def __init__(self, n_features: int = 384):
        self.vectorizer = HashingVectorizer(
            n_features=n_features,
            alternate_sign=False,
            norm="l2",
            stop_words="english",
            ngram_range=(1, 2),
        )

    def embed_documents(self, texts: List[str]) -> List[List[float]]:
        return self.vectorizer.transform(texts).toarray().astype(np.float32).tolist()

    def embed_query(self, text: str) -> List[float]:
        return self.vectorizer.transform([text]).toarray().astype(np.float32)[0].tolist()


class SemanticEmbeddings:
    """384-dim sentence-transformers embeddings (all-MiniLM-L6-v2) with hashing fallback."""

    def __init__(self, model_name: str = "all-MiniLM-L6-v2"):
        self.model_name = model_name
        self.fallback = HashingEmbeddings(n_features=384)

    def embed_documents(self, texts: List[str]) -> List[List[float]]:
        model = _get_semantic_model(self.model_name)
        if model is not None:
            embs = model.encode(texts, normalize_embeddings=True, show_progress_bar=False)
            return np.asarray(embs, dtype=np.float32).tolist()
        return self.fallback.embed_documents(texts)

    def embed_query(self, text: str) -> List[float]:
        model = _get_semantic_model(self.model_name)
        if model is not None:
            emb = model.encode([text], normalize_embeddings=True, show_progress_bar=False)[0]
            return np.asarray(emb, dtype=np.float32).tolist()
        return self.fallback.embed_query(text)


@dataclass
class PolicyRAGRetriever:
    persist_dir: str = "./chroma_db/protests"
    collection_name: str = "langchain"

    def __post_init__(self) -> None:
        self.embedding_function = SemanticEmbeddings()

    def _get_collection(self):
        os.makedirs(self.persist_dir, exist_ok=True)
        client = PersistentClient(path=self.persist_dir)
        return client.get_or_create_collection(
            name=self.collection_name,
            metadata={"hnsw:space": "cosine"},
        )

    def _search_with_meta(self, query: str, k: int = 4) -> List[Tuple[str, Dict[str, Any], float]]:
        try:
            collection = self._get_collection()
            if collection.count() == 0:
                return []
            q_emb = self.embedding_function.embed_query(query)
            res = collection.query(
                query_embeddings=[q_emb],
                n_results=min(max(1, k * 2), collection.count()),
                include=["documents", "metadatas", "distances"],
            )
            docs = (res or {}).get("documents", [[]])[0] or []
            metas = (res or {}).get("metadatas", [[]])[0] or []
            dists = (res or {}).get("distances", [[]])[0] or []

            pairs: List[Tuple[str, Dict[str, Any], float]] = []
            seen = set()
            for idx, doc in enumerate(docs):
                text = (doc or "").strip()
                if not text:
                    continue
                key = text[:120]
                if key in seen:
                    continue
                seen.add(key)
                meta = metas[idx] if idx < len(metas) and isinstance(metas[idx], dict) else {}
                dist = float(dists[idx]) if idx < len(dists) else 1.0
                pairs.append((text, meta, dist))
                if len(pairs) >= k:
                    break
            return pairs
        except Exception:
            return []

    def _search(self, query: str, k: int = 4) -> List[str]:
        return [text for text, _, _ in self._search_with_meta(query, k=k)]

    def _format_results_with_meta(
        self,
        query: str,
        pairs: List[Tuple[str, Dict[str, Any], float]],
        header: str,
    ) -> str:
        if not pairs:
            return f"{header}: No indexed context found for {query}."

        lines = [f"{header}:"]
        for text, meta, dist in pairs:
            sev = str(meta.get("severity", "unknown")).upper()
            highlight = "TRUE" if meta.get("should_highlight") else "FALSE"
            cat = str(meta.get("category", "general"))
            src = str(meta.get("source_file", "rag"))
            sim = max(0.0, min(1.0, 1.0 - dist))
            snippet = text.replace("\n", " ")[:360]
            lines.append(
                f"- [SIM={sim:.2f} | CATEGORY={cat} | SEVERITY={sev} | HIGHLIGHT={highlight} | SRC={src}] {snippet}"
            )
        return "\n".join(lines)

    def retrieve_historical_precedents(self, policy_type: str, k: int = 4) -> str:
        pairs = self._search_with_meta(policy_type, k=k)
        return self._format_results_with_meta(policy_type, pairs, "Historical precedents")

    def retrieve_financial_context(self, policy_topic: str, k: int = 2) -> str:
        pairs = self._search_with_meta(f"financial economic budget impact {policy_topic}", k=k)
        return self._format_results_with_meta(policy_topic, pairs, "Financial context")

    def retrieve_demographic_context(self, income_class: str, policy_topic: str, k: int = 2) -> str:
        pairs = self._search_with_meta(f"{income_class} group community impact {policy_topic}", k=k)
        return self._format_results_with_meta(policy_topic, pairs, "Demographic context")

    def retrieve_economic_baseline(self, k: int = 3) -> str:
        pairs = self._search_with_meta("economic baseline indicators gdp inflation india", k=k)
        return self._format_results_with_meta("economic baseline", pairs, "Economic baseline")

    def enhance_policy_with_context(self, policy_text: str) -> str:
        """Helper to get a combination of historical contexts"""
        precedents = self.retrieve_historical_precedents(policy_text[:200], k=4)
        financial = self.retrieve_financial_context(policy_text[:200], k=2)
        return f"{precedents}\n\n{financial}"


def analyze_policy_with_rag(policy_text: str) -> dict:
    """Analyze policy with RAG and prediction engine"""
    from agents.policy_predictor import PolicyPredictionEngine
    import asyncio
    import concurrent.futures

    retriever = PolicyRAGRetriever()
    enhanced_context = retriever.enhance_policy_with_context(policy_text)

    predictor = PolicyPredictionEngine()
    coro = predictor.comprehensive_policy_analysis(
        policy_text=policy_text,
        historical_context=enhanced_context,
        web_context=""
    )

    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:
        loop = None

    if loop is not None and loop.is_running():
        with concurrent.futures.ThreadPoolExecutor() as executor:
            future = executor.submit(lambda: asyncio.run(coro))
            analysis = future.result()
    else:
        analysis = asyncio.run(coro)

    return {
        "analysis": analysis,
        "report": f"RAG-enhanced analysis completed for: {policy_text[:100]}"
    }
