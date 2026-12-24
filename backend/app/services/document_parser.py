"""
Multi-format policy document validator & text extractor.

Enforces 6 validation layers so ONLY genuine policy / legislative / regulatory
documents can be uploaded:
1. Extension, double-extension, empty-file & size gate (max 10 MB, max 150 PDF pages)
2. Magic-byte & archive integrity check (anti-spoofing, encrypted PDF & ZIP-bomb protection)
3. Minimum readable content & gibberish / binary-noise check
4. Negative document-type detector (resumes, invoices, receipts, code, recipes, tickets, etc.)
5. Weighted Indian & public-policy domain keyword scoring
6. AI semantic verifier (Groq) strictly for ambiguous/borderline uploads
"""

from __future__ import annotations

import io
import json
import re
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any, Dict, List, Tuple

from werkzeug.datastructures import FileStorage
from werkzeug.utils import secure_filename

SUPPORTED_EXTENSIONS = {".pdf", ".docx", ".txt", ".md", ".csv", ".json"}
DANGEROUS_EXTENSIONS = {
    ".exe", ".bat", ".cmd", ".sh", ".ps1", ".js", ".jsx", ".ts", ".tsx",
    ".py", ".php", ".rb", ".java", ".cpp", ".c", ".dll", ".vbs", ".jar", ".msi",
}

MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024  # 10 MB
MAX_PDF_PAGES = 150
MAX_DOCX_XML_BYTES = 25 * 1024 * 1024  # 25 MB uncompressed cap (ZIP-bomb protection)
MAX_EXTRACTED_CHARS = 120_000
MIN_EXTRACTED_CHARS = 80
MIN_EXTRACTED_WORDS = 15

# High-signal legislative / regulatory / statutory terms (weight 2)
LEGAL_POLICY_TERMS = {
    "bill", "act", "amendment", "ordinance", "gazette", "notification",
    "memorandum", "parliament", "lok sabha", "rajya sabha", "statute",
    "statutory", "regulation", "regulatory", "guideline", "guidelines",
    "framework", "draft policy", "white paper", "standing committee",
    "ministry", "government of india", "central government", "state government",
    "cabinet", "clause", "sub-section", "schedule", "enacted", "repeal",
    "public consultation", "gazetted", "constitutional", "constitution",
    "tribunal", "commission", "authority", "directive", "resolution",
    "vidhan sabha", "mantralaya", "niti aayog", "prs legislative",
    "gazette of india", "explanatory memorandum", "statement of objects",
}

# Public-policy, governance, fiscal & sector terms (weight 1)
POLICY_DOMAIN_TERMS = {
    "policy", "scheme", "yojana", "subsidy", "subsidies", "tax", "taxation",
    "gst", "excise", "tariff", "duty", "budget", "fiscal", "revenue",
    "expenditure", "allocation", "pension", "welfare", "grant", "quota",
    "reservation", "employment", "labour", "labor", "agriculture", "farmer",
    "msp", "education", "healthcare", "insurance", "infrastructure", "energy",
    "environment", "emissions", "banking", "rbi", "sebi", "trai", "fdi",
    "trade", "export", "import", "compliance", "licensing", "enforcement",
    "penalty", "penalties", "beneficiary", "beneficiaries", "eligibility",
    "implementation", "rollout", "stakeholder", "governance", "reform",
    "reforms", "privatisation", "privatization", "disinvestment", "public sector",
    "digital", "privacy", "data protection", "telecom", "transport", "housing",
    "municipal", "panchayat", "urban", "rural", "citizens", "public",
    "national", "india", "indian", "union", "rupee", "rupees", "crore",
    "crores", "lakh", "inr", "cbdt", "cbic", "gst council", "pradhan mantri",
    "supreme court", "high court", "amend", "provisions", "objectives",
    "mandate", "exemption", "exemptions", "cess", "surcharge", "levy",
    "procurement", "disbursement", "incentive", "incentives", "pilot",
    "monitoring", "evaluation", "accountability", "transparency",
}

# Clearly non-policy document signatures: (category_label, strong_markers)
NON_POLICY_SIGNATURES: List[Tuple[str, Tuple[str, ...]]] = [
    (
        "resume or CV",
        (
            "curriculum vitae", "work experience", "technical skills",
            "professional summary", "education qualification", "linkedin.com",
            "github.com", "bachelor of technology", "b.tech", "cgpa",
            "career objective", "references available", "soft skills",
            "hobbies", "internships", "certifications",
        ),
    ),
    (
        "invoice, receipt, or billing statement",
        (
            "tax invoice", "invoice no", "invoice number", "bill to", "ship to",
            "grand total", "subtotal", "amount due", "payment due", "thank you for your business",
            "receipt no", "card ending", "upi ref", "transaction id",
            "account statement", "opening balance", "closing balance",
        ),
    ),
    (
        "academic assignment or exam paper",
        (
            "attempt all questions", "maximum marks", "time allowed",
            "roll number", "semester exam", "mid-term", "multiple choice",
            "question 1", "q1.", "answer any", "submitted to", "assignment",
            "lab manual", "experiment no", "aim:", "apparatus:",
        ),
    ),
    (
        "source code or software config file",
        (
            "function(", "def ", "import ", "export default", "console.log",
            "class ", "const ", "return ", "public static void", "#include",
            "\"dependencies\"", "\"devdependencies\"", "\"scripts\"",
        ),
    ),
    (
        "recipe or food menu",
        (
            "ingredients:", "preheat oven", "tablespoon", "teaspoon",
            "simmer for", "garnish with", "servings:", "prep time", "cook time",
        ),
    ),
    (
        "travel ticket or booking confirmation",
        (
            "boarding pass", "pnr number", "flight number", "departure time",
            "arrival time", "seat number", "check-in", "booking id", "e-ticket",
        ),
    ),
    (
        "medical report or prescription",
        (
            "prescription", "patient name", "dosage", "rx:", "blood pressure",
            "hemoglobin", "diagnosis:", "consulting doctor", "pathology",
            "laboratory report",
        ),
    ),
    (
        "employment offer or salary slip",
        (
            "payslip", "salary slip", "basic pay", "hra", "pf deduction",
            "net pay", "offer of employment", "ctc", "dear candidate",
            "joining date", "employee id",
        ),
    ),
]


def _decode_bytes(raw: bytes) -> str:
    for enc in ("utf-8-sig", "utf-8", "cp1252", "latin-1"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    return raw.decode("utf-8", errors="ignore")


def _extract_pdf(raw: bytes) -> tuple[str, int]:
    """Validate PDF magic header, encryption, page cap, and extract text."""
    if not raw.lstrip()[:5] == b"%PDF-":
        raise ValueError(
            "Invalid PDF file: file content does not match PDF format. "
            "Please upload a genuine policy PDF document."
        )

    # Primary: PyMuPDF (fast, accurate layout ordering & encryption check)
    try:
        import fitz  # PyMuPDF

        doc = fitz.open(stream=raw, filetype="pdf")
        try:
            if doc.is_encrypted:
                raise ValueError(
                    "Password-protected PDFs are not supported. "
                    "Please upload an unlocked policy PDF."
                )
            page_count = len(doc)
            if page_count == 0:
                raise ValueError("Uploaded PDF contains no pages.")
            if page_count > MAX_PDF_PAGES:
                raise ValueError(
                    f"PDF has {page_count} pages (maximum allowed is {MAX_PDF_PAGES}). "
                    "Please upload the relevant policy summary or section."
                )
            pages = [page.get_text("text").strip() for page in doc]
            text = "\n\n".join(p for p in pages if p)
            if text.strip():
                return text, page_count
        finally:
            doc.close()
    except ValueError:
        raise
    except Exception:
        pass

    # Fallback: pypdf
    from pypdf import PdfReader

    try:
        reader = PdfReader(io.BytesIO(raw))
        if reader.is_encrypted:
            raise ValueError(
                "Password-protected PDFs are not supported. "
                "Please upload an unlocked policy PDF."
            )
        page_count = len(reader.pages)
        if page_count == 0:
            raise ValueError("Uploaded PDF contains no pages.")
        if page_count > MAX_PDF_PAGES:
            raise ValueError(
                f"PDF has {page_count} pages (maximum allowed is {MAX_PDF_PAGES}). "
                "Please upload the relevant policy summary or section."
            )
        pages = [(page.extract_text() or "").strip() for page in reader.pages]
        return "\n\n".join(p for p in pages if p), page_count
    except ValueError:
        raise
    except Exception as exc:
        raise ValueError(f"Could not read PDF file (corrupted or unsupported): {exc}")


def _extract_docx(raw: bytes) -> tuple[str, int]:
    """Validate DOCX ZIP integrity (anti-spoof & ZIP-bomb) and extract text."""
    if not raw.startswith(b"PK\x03\x04"):
        raise ValueError(
            "Invalid DOCX file: file content does not match DOCX format."
        )

    w_ns = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
    paragraphs = []
    try:
        with zipfile.ZipFile(io.BytesIO(raw)) as zf:
            names = set(zf.namelist())
            if "word/document.xml" not in names or "[Content_Types].xml" not in names:
                raise ValueError(
                    "Invalid DOCX file: missing required Office document structure."
                )
            info = zf.getinfo("word/document.xml")
            if info.file_size > MAX_DOCX_XML_BYTES:
                raise ValueError("DOCX file exceeds safe uncompressed size limits.")
            if info.compress_size > 0 and (info.file_size / info.compress_size) > 120:
                raise ValueError("DOCX file rejected due to abnormal compression ratio.")
            xml_bytes = zf.read("word/document.xml")
    except ValueError:
        raise
    except zipfile.BadZipFile:
        raise ValueError("Invalid or corrupted DOCX file.")

    root = ET.fromstring(xml_bytes)
    for p in root.iter(f"{w_ns}p"):
        texts = [t.text for t in p.iter(f"{w_ns}t") if t.text]
        line = "".join(texts).strip()
        if line:
            paragraphs.append(line)

    return "\n".join(paragraphs), 1


def _validate_plain_text_bytes(raw: bytes, ext: str) -> str:
    """Reject binary payloads masquerading as text/md/csv/json files."""
    if b"\x00" in raw[:4096]:
        raise ValueError(
            f"Invalid {ext.upper()} file: binary content detected instead of readable text."
        )
    decoded = _decode_bytes(raw)
    sample = decoded[:2000]
    if sample:
        control_chars = sum(1 for ch in sample if ord(ch) < 32 and ch not in "\n\r\t")
        if (control_chars / len(sample)) > 0.05:
            raise ValueError(
                f"Invalid {ext.upper()} file: excessive control/binary characters detected."
            )
    return decoded


def _check_text_quality(text: str) -> None:
    """Ensure extracted content is meaningful prose rather than empty/gibberish text."""
    if len(text) < MIN_EXTRACTED_CHARS:
        raise ValueError(
            "Uploaded document is too short to be a policy document "
            f"(minimum {MIN_EXTRACTED_CHARS} characters required)."
        )

    words = re.findall(r"[A-Za-z0-9\u0900-\u097F]+", text)
    if len(words) < MIN_EXTRACTED_WORDS:
        raise ValueError(
            "Uploaded document does not contain enough readable words to be analyzed as a policy."
        )

    # Guard against binary noise / garbage symbols
    sample = text[:3000]
    meaningful_chars = sum(1 for ch in sample if ch.isalnum() or ch.isspace() or ch in ".,;:()-/'\"%₹$&")
    if sample and (meaningful_chars / len(sample)) < 0.55:
        raise ValueError(
            "Uploaded document contains mostly unreadable symbols or non-text data."
        )


def _count_term_hits(lower_text: str, terms: set[str]) -> List[str]:
    hits = []
    for term in terms:
        if " " in term:
            if term in lower_text:
                hits.append(term)
        else:
            if re.search(rf"\b{re.escape(term)}\b", lower_text):
                hits.append(term)
    return hits


def _detect_non_policy_type(lower_text: str) -> Tuple[str | None, int]:
    """Return strongest non-policy category label and its marker hit count."""
    best_label: str | None = None
    best_hits = 0
    for label, markers in NON_POLICY_SIGNATURES:
        hits = sum(1 for m in markers if m in lower_text)
        if hits > best_hits:
            best_hits = hits
            best_label = label
    return best_label, best_hits


def _verify_policy_with_ai(text: str, filename: str) -> Dict[str, Any]:
    """Run a fast Groq JSON classification call strictly for ambiguous uploads."""
    try:
        from rag.groq_client import generate, response_text

        excerpt = text[:2800]
        prompt = (
            "You are a strict document gatekeeper for PolicyAgentX, an Indian government policy simulator.\n"
            "Decide whether the uploaded document excerpt below is a genuine government policy, bill, act, "
            "amendment, scheme, draft regulation, budget/fiscal proposal, official guideline, policy brief, "
            "or structured policy data intended for policy analysis.\n"
            "REJECT resumes/CVs, invoices, receipts, bank statements, homework/exams, lecture notes, novels, "
            "poems, recipes, travel tickets, medical reports, source code, software configs, marketing brochures, "
            "random chat logs, or unrelated personal files.\n\n"
            f"FILENAME: {filename}\n"
            f"EXCERPT:\n{excerpt}\n\n"
            "Return VALID JSON ONLY:\n"
            '{"is_policy_document": true|false, "document_type": "<short label>", '
            '"is_india_relevant": true|false, "confidence": <0-100>, '
            '"reason": "<concise 1-sentence explanation>"}'
        )

        raw = response_text(
            generate(
                prompt,
                model="openai/gpt-oss-120b",
                temperature=0.0,
                max_tokens=300,
                json_mode=True,
            )
        )
        if not raw.strip():
            return {"ok": False}

        parsed = json.loads(raw.strip())
        if not isinstance(parsed, dict) or "is_policy_document" not in parsed:
            return {"ok": False}

        return {
            "ok": True,
            "is_policy_document": bool(parsed.get("is_policy_document")),
            "document_type": str(parsed.get("document_type", "unknown")).strip()[:80],
            "is_india_relevant": bool(parsed.get("is_india_relevant", True)),
            "confidence": int(round(float(parsed.get("confidence", 70)))),
            "reason": str(parsed.get("reason", "")).strip()[:240],
        }
    except Exception:
        return {"ok": False}


def validate_policy_document(text: str, filename: str) -> Dict[str, Any]:
    """
    Validate that extracted document text is actually a policy document.
    Raises ValueError with a clear user-facing explanation if rejected.
    """
    _check_text_quality(text)

    sample = text[:16_000].lower()
    legal_hits = _count_term_hits(sample, LEGAL_POLICY_TERMS)
    domain_hits = _count_term_hits(sample, POLICY_DOMAIN_TERMS)
    policy_score = len(legal_hits) * 2 + len(domain_hits)

    neg_label, neg_hits = _detect_non_policy_type(sample)

    # Immediate reject: strong non-policy signature (e.g. resume, invoice, code, recipe, ticket)
    if neg_label and neg_hits >= 3 and len(legal_hits) < 3 and policy_score < 14:
        raise ValueError(
            f"Upload rejected: this appears to be a {neg_label}, not a policy document. "
            "Please upload a government policy, bill, scheme, regulation, or policy brief."
        )

    # Immediate reject: clearly zero policy signal
    if policy_score == 0:
        hint = f" (looks like a {neg_label})" if neg_label and neg_hits >= 2 else ""
        raise ValueError(
            f"Upload rejected: no policy, legal, or governance content detected{hint}. "
            "Only policy documents are allowed here."
        )

    # Fast accept: unmistakably strong legislative / policy document
    if (len(legal_hits) >= 2 and policy_score >= 8 and neg_hits <= 1) or (
        len(legal_hits) >= 4 and policy_score >= 16 and neg_hits <= 2
    ):
        return {
            "is_policy": True,
            "document_type": "Policy / Legislative Document",
            "method": "heuristic",
            "confidence": min(96, 70 + policy_score),
            "policy_score": policy_score,
            "india_relevant": True,
        }

    # Borderline / ambiguous document -> verify semantically with AI
    ai_check = _verify_policy_with_ai(text, filename)
    if ai_check.get("ok"):
        if not ai_check["is_policy_document"]:
            doc_type = ai_check.get("document_type") or "non-policy file"
            reason = ai_check.get("reason") or "Only policy, bill, scheme, or regulatory documents can be uploaded."
            raise ValueError(f"Upload rejected ({doc_type}): {reason}")

        return {
            "is_policy": True,
            "document_type": ai_check.get("document_type") or "Policy Document",
            "method": "ai",
            "confidence": ai_check.get("confidence", 75),
            "policy_score": policy_score,
            "india_relevant": ai_check.get("is_india_relevant", True),
        }

    # Fail-closed fallback if AI verifier is temporarily unavailable
    if neg_label and neg_hits >= 2 and policy_score < 12:
        raise ValueError(
            f"Upload rejected: this file resembles a {neg_label} rather than a policy document."
        )
    if len(legal_hits) < 1 or policy_score < 5:
        raise ValueError(
            "Upload rejected: could not verify this file as a policy document. "
            "Please upload an official bill, act, scheme, regulation, or policy brief."
        )

    return {
        "is_policy": True,
        "document_type": "Policy Document",
        "method": "heuristic_fallback",
        "confidence": 65,
        "policy_score": policy_score,
        "india_relevant": True,
    }


def extract_document_text(file_storage: FileStorage) -> Dict[str, Any]:
    """Validate and extract readable text from an uploaded policy document."""
    if not file_storage or not getattr(file_storage, "filename", None):
        raise ValueError("No file uploaded")

    original_name = str(file_storage.filename).strip()
    suffixes = [s.lower() for s in Path(original_name).suffixes]
    ext = suffixes[-1] if suffixes else ""

    # Block disguised double extensions (e.g., payload.exe.pdf, script.py.txt)
    if len(suffixes) > 1 and any(s in DANGEROUS_EXTENSIONS for s in suffixes[:-1]):
        raise ValueError("Upload rejected: suspicious double file extension detected.")

    if ext not in SUPPORTED_EXTENSIONS:
        supported_list = ", ".join(sorted(SUPPORTED_EXTENSIONS))
        raise ValueError(
            f"Unsupported file type '{ext or 'unknown'}'. Only policy documents in "
            f"{supported_list} formats are allowed."
        )

    safe_name = secure_filename(original_name) or f"document{ext}"
    raw = file_storage.read()
    if not raw:
        raise ValueError("Uploaded file is empty.")
    if len(raw) > MAX_FILE_SIZE_BYTES:
        mb = len(raw) / (1024 * 1024)
        raise ValueError(f"File is too large ({mb:.1f} MB). Maximum allowed size is 10 MB.")

    page_count = 1
    if ext == ".pdf":
        text, page_count = _extract_pdf(raw)
    elif ext == ".docx":
        text, page_count = _extract_docx(raw)
    elif ext == ".json":
        decoded = _validate_plain_text_bytes(raw, ext)
        try:
            parsed_json = json.loads(decoded)
            if not isinstance(parsed_json, (dict, list)):
                raise ValueError("Invalid JSON policy file: expected a JSON object or array.")
            text = json.dumps(parsed_json, indent=2, ensure_ascii=False)
        except json.JSONDecodeError as exc:
            raise ValueError(f"Invalid JSON file: {exc.msg}")
    else:
        text = _validate_plain_text_bytes(raw, ext)

    text = (text or "").strip()
    if not text:
        raise ValueError(
            "No readable text could be extracted from the uploaded document. "
            "If this is a scanned image PDF, please upload a text-based PDF or DOCX/TXT file."
        )

    # Enforce strict policy-only content validation before accepting the file
    validation = validate_policy_document(text, safe_name)

    truncated = False
    if len(text) > MAX_EXTRACTED_CHARS:
        text = text[:MAX_EXTRACTED_CHARS]
        truncated = True

    return {
        "filename": safe_name,
        "extension": ext,
        "text": text,
        "char_count": len(text),
        "page_count": page_count,
        "truncated": truncated,
        "validation": validation,
    }
