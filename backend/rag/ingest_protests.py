"""
Ingest & train the protest/communal-tension ChromaDB RAG store using
semantic sentence-transformers embeddings (all-MiniLM-L6-v2).

Loads:
- Curated structured cases: backend/rag/DATA/protests/indian_protest_and_communal_tension_cases.txt
- High-risk / protest-prone real policy PDFs: backend/rag/DATA/protests/*.pdf
- Low-risk / beneficial / regulatory real policy PDFs: backend/rag/DATA/policies_low_risk/*.pdf

Indexes them into backend/chroma_db/protests (collection: "langchain")
with cosine similarity and structured metadata (category, severity, should_highlight).

Run from backend/:
    python -m rag.ingest_protests
"""

from __future__ import annotations

import os
import sys
import uuid
from pathlib import Path
from typing import Any, Dict, List

import chromadb
from langchain_text_splitters import RecursiveCharacterTextSplitter

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from rag.policy_rag_retriever import SemanticEmbeddings
from rag.src.data_loader import load_all_documents

PROTESTS_DATA_DIR = BACKEND_DIR / "rag" / "DATA" / "protests"
LOW_RISK_DATA_DIR = BACKEND_DIR / "rag" / "DATA" / "policies_low_risk"
PERSIST_DIR = BACKEND_DIR / "chroma_db" / "protests"
COLLECTION_NAME = "langchain"

# Per-file metadata overrides for real policy PDFs so retrieval gives accurate risk signals
PDF_METADATA_HINTS: Dict[str, Dict[str, Any]] = {
    "Waqf_Amendment_Bill_2024.pdf": {
        "category": "communal_tension",
        "severity": "high",
        "should_highlight": True,
    },
    "Citizenship-Amendment-Act-2019.pdf": {
        "category": "communal_tension",
        "severity": "severe",
        "should_highlight": True,
    },
    "Language-dataset.pdf": {
        "category": "identity_protest",
        "severity": "high",
        "should_highlight": True,
    },
    "Cauvery-Water-Dispute.pdf": {
        "category": "regional_conflict",
        "severity": "high",
        "should_highlight": True,
    },
    "The_Cauvery_River_Water_Dispute_A_Human_Rights_Per.pdf": {
        "category": "regional_conflict",
        "severity": "high",
        "should_highlight": True,
    },
    "NewFarmActs2020.pdf": {
        "category": "mass_economic_protest",
        "severity": "severe",
        "should_highlight": True,
    },
    "Farmers (Empowerment and protection) bill, 2020.pdf": {
        "category": "mass_economic_protest",
        "severity": "severe",
        "should_highlight": True,
    },
    "India Farmer Demonstrations Continue Against Historic Agricultural Market Reforms_New Delhi_India_12-04-2020.pdf": {
        "category": "mass_economic_protest",
        "severity": "severe",
        "should_highlight": True,
    },
    "Bharatiya_Nyaya_Sanhita_2023_PRS.pdf": {
        "category": "mass_economic_protest",
        "severity": "high",
        "should_highlight": True,
    },
    "Industrial_Relations_Code_2020_PRS_Summary.pdf": {
        "category": "mass_economic_protest",
        "severity": "high",
        "should_highlight": True,
    },
    "Land_Acquisition_RFCTLARR_2013.pdf": {
        "category": "mass_economic_protest",
        "severity": "high",
        "should_highlight": True,
    },
    "Land_Acquisition_Amendment_2015_Summary.pdf": {
        "category": "mass_economic_protest",
        "severity": "high",
        "should_highlight": True,
    },
    "Agnipath_MPR_June_2022_PRS.pdf": {
        "category": "mass_economic_protest",
        "severity": "high",
        "should_highlight": True,
    },
    "DPDP_Act_2023_PRS.pdf": {
        "category": "routine_minor_policy",
        "severity": "low",
        "should_highlight": False,
    },
    "Ayushman_Bharat_PMJAY_Health_Analysis_PRS.pdf": {
        "category": "beneficial_policy",
        "severity": "low",
        "should_highlight": False,
    },
    "PM_KISAN_Operational_Guidelines.pdf": {
        "category": "beneficial_policy",
        "severity": "low",
        "should_highlight": False,
    },
    "NEP_2020_PRS_Education.pdf": {
        "category": "moderate_routine_policy",
        "severity": "moderate",
        "should_highlight": False,
    },
}


def _parse_curated_cases(txt_path: Path) -> List[Dict[str, Any]]:
    if not txt_path.exists():
        return []

    raw = txt_path.read_text(encoding="utf-8")
    blocks = [b.strip() for b in raw.split("=== CASE ") if b.strip()]
    records: List[Dict[str, Any]] = []

    for block in blocks:
        full_text = f"=== CASE {block}"
        meta: Dict[str, Any] = {
            "source_file": txt_path.name,
            "source_type": "curated_case",
            "category": "protest_case",
            "severity": "moderate",
            "should_highlight": False,
        }
        for line in full_text.splitlines():
            upper = line.strip().upper()
            if upper.startswith("CATEGORY:"):
                meta["category"] = line.split(":", 1)[1].strip().lower()
            elif upper.startswith("SEVERITY:"):
                meta["severity"] = line.split(":", 1)[1].strip().lower()
            elif upper.startswith("HIGHLIGHT_PROTEST:"):
                meta["should_highlight"] = line.split(":", 1)[1].strip().upper() == "TRUE"
            elif upper.startswith("PROTEST_RISK_SCORE:"):
                try:
                    meta["reference_score"] = int(line.split(":", 1)[1].strip())
                except ValueError:
                    pass
        records.append({"text": full_text, "metadata": meta})

    return records


def _collect_pdf_chunks(
    folder: Path,
    default_category: str,
    default_severity: str,
    default_highlight: bool,
    splitter: RecursiveCharacterTextSplitter,
    max_pages_per_pdf: int = 25,
) -> tuple[List[str], List[Dict[str, Any]], List[str]]:
    if not folder.exists():
        return [], [], []

    docs = [
        d for d in load_all_documents(str(folder))
        if str(d.metadata.get("source", "")).lower().endswith(".pdf")
    ]

    # Cap gigantic statutory PDFs at their most representative opening pages so
    # one 100-page Act doesn't drown out all other policies during retrieval.
    page_counts: Dict[str, int] = {}
    capped_docs = []
    for d in docs:
        src_name = Path(str(d.metadata.get("source", "pdf"))).name
        count = page_counts.get(src_name, 0)
        if count < max_pages_per_pdf:
            capped_docs.append(d)
            page_counts[src_name] = count + 1

    chunks = splitter.split_documents(capped_docs) if capped_docs else []
    print(f"[INFO] {folder.name}: {len(capped_docs)}/{len(docs)} pages -> {len(chunks)} chunks")

    texts, metas, ids = [], [], []
    for idx, chunk in enumerate(chunks):
        content = (chunk.page_content or "").strip()
        if len(content) < 80:
            continue
        src_name = Path(str(chunk.metadata.get("source", "pdf"))).name
        hint = PDF_METADATA_HINTS.get(src_name, {})
        texts.append(content)
        metas.append(
            {
                "source_file": src_name,
                "source_type": "real_policy_pdf",
                "category": hint.get("category", default_category),
                "severity": hint.get("severity", default_severity),
                "should_highlight": bool(hint.get("should_highlight", default_highlight)),
                "page": int(chunk.metadata.get("page", 0) or 0),
            }
        )
        ids.append(f"{folder.name}_{idx}_{uuid.uuid4().hex[:8]}")

    return texts, metas, ids


def ingest_protest_rag(reset: bool = True) -> int:
    os.makedirs(PERSIST_DIR, exist_ok=True)
    embedder = SemanticEmbeddings(model_name="all-MiniLM-L6-v2")

    client = chromadb.PersistentClient(path=str(PERSIST_DIR))
    if reset:
        try:
            client.delete_collection(name=COLLECTION_NAME)
        except Exception:
            pass
    collection = client.get_or_create_collection(
        name=COLLECTION_NAME,
        metadata={"hnsw:space": "cosine"},
    )

    texts: List[str] = []
    metadatas: List[Dict[str, Any]] = []
    ids: List[str] = []

    # 1. Curated structured cases (communal tension, identity, mass strikes, and low-risk contrasts)
    curated_path = PROTESTS_DATA_DIR / "indian_protest_and_communal_tension_cases.txt"
    curated_records = _parse_curated_cases(curated_path)
    for idx, rec in enumerate(curated_records):
        texts.append(rec["text"])
        metadatas.append(rec["metadata"])
        ids.append(f"curated_{idx}_{uuid.uuid4().hex[:8]}")
    print(f"[INFO] Prepared {len(curated_records)} curated policy/tension cases")

    splitter = RecursiveCharacterTextSplitter(
        chunk_size=900,
        chunk_overlap=160,
        length_function=len,
        separators=["\n\n", "\n", ". ", " ", ""],
    )

    # 2. High-risk / protest-prone real policy PDFs
    t1, m1, i1 = _collect_pdf_chunks(
        PROTESTS_DATA_DIR, "historical_protest", "high", True, splitter, max_pages_per_pdf=20
    )
    texts.extend(t1); metadatas.extend(m1); ids.extend(i1)

    # 3. Low-risk / beneficial / regulatory real policy PDFs
    t2, m2, i2 = _collect_pdf_chunks(
        LOW_RISK_DATA_DIR, "beneficial_policy", "low", False, splitter, max_pages_per_pdf=20
    )
    texts.extend(t2); metadatas.extend(m2); ids.extend(i2)

    # 4. Embed & insert in safe batches using semantic embeddings
    batch_size = 64
    total = len(texts)
    print(f"[INFO] Embedding {total} total entries with all-MiniLM-L6-v2...")
    for start in range(0, total, batch_size):
        end = min(start + batch_size, total)
        batch_texts = texts[start:end]
        batch_metas = metadatas[start:end]
        batch_ids = ids[start:end]
        batch_embs = embedder.embed_documents(batch_texts)
        collection.add(
            ids=batch_ids,
            documents=batch_texts,
            metadatas=batch_metas,
            embeddings=batch_embs,
        )
        print(f"  -> indexed {end}/{total}")

    final_count = collection.count()
    print(f"[SUCCESS] Indexed {final_count} entries into {PERSIST_DIR} (collection='{COLLECTION_NAME}', cosine + MiniLM)")
    return final_count


if __name__ == "__main__":
    ingest_protest_rag(reset=True)
