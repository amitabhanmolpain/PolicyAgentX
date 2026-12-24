"""
Multi-format policy document text extractor.

Supports:
- .pdf  (PyMuPDF / fitz primary, pypdf fallback)
- .docx (stdlib zipfile + XML paragraph extraction — zero extra deps)
- .txt, .md (UTF-8 with latin-1 fallback)
- .csv  (UTF-8 text)
- .json (formatted UTF-8 JSON)
"""

from __future__ import annotations

import io
import json
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any, Dict

from werkzeug.datastructures import FileStorage
from werkzeug.utils import secure_filename

SUPPORTED_EXTENSIONS = {".pdf", ".docx", ".txt", ".md", ".csv", ".json"}
MAX_EXTRACTED_CHARS = 120_000


def _decode_bytes(raw: bytes) -> str:
    for enc in ("utf-8-sig", "utf-8", "cp1252", "latin-1"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    return raw.decode("utf-8", errors="ignore")


def _extract_pdf(raw: bytes) -> tuple[str, int]:
    """Extract text from PDF bytes using PyMuPDF (fitz) with pypdf fallback."""
    # Primary: PyMuPDF (fast, accurate layout ordering)
    try:
        import fitz  # PyMuPDF

        doc = fitz.open(stream=raw, filetype="pdf")
        try:
            pages = [page.get_text("text").strip() for page in doc]
            page_count = len(pages)
            text = "\n\n".join(p for p in pages if p)
            if text.strip():
                return text, page_count
        finally:
            doc.close()
    except Exception:
        pass

    # Fallback: pypdf
    from pypdf import PdfReader

    reader = PdfReader(io.BytesIO(raw))
    pages = [(page.extract_text() or "").strip() for page in reader.pages]
    return "\n\n".join(p for p in pages if p), len(pages)


def _extract_docx(raw: bytes) -> tuple[str, int]:
    """Extract paragraph & table text from a .docx archive using stdlib XML."""
    w_ns = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
    paragraphs = []
    with zipfile.ZipFile(io.BytesIO(raw)) as zf:
        if "word/document.xml" not in zf.namelist():
            raise ValueError("Invalid DOCX file: missing word/document.xml")
        xml_bytes = zf.read("word/document.xml")

    root = ET.fromstring(xml_bytes)
    for p in root.iter(f"{w_ns}p"):
        texts = [t.text for t in p.iter(f"{w_ns}t") if t.text]
        line = "".join(texts).strip()
        if line:
            paragraphs.append(line)

    return "\n".join(paragraphs), 1


def extract_document_text(file_storage: FileStorage) -> Dict[str, Any]:
    """Validate and extract readable text from an uploaded policy document."""
    if not file_storage or not getattr(file_storage, "filename", None):
        raise ValueError("No file uploaded")

    original_name = str(file_storage.filename).strip()
    ext = Path(original_name).suffix.lower()
    if ext not in SUPPORTED_EXTENSIONS:
        supported_list = ", ".join(sorted(SUPPORTED_EXTENSIONS))
        raise ValueError(f"Unsupported file type '{ext or 'unknown'}'. Supported formats: {supported_list}")

    safe_name = secure_filename(original_name) or f"document{ext}"
    raw = file_storage.read()
    if not raw:
        raise ValueError("Uploaded file is empty")

    page_count = 1
    if ext == ".pdf":
        text, page_count = _extract_pdf(raw)
    elif ext == ".docx":
        text, page_count = _extract_docx(raw)
    elif ext == ".json":
        decoded = _decode_bytes(raw)
        try:
            text = json.dumps(json.loads(decoded), indent=2, ensure_ascii=False)
        except json.JSONDecodeError:
            text = decoded
    else:
        text = _decode_bytes(raw)

    text = (text or "").strip()
    if not text:
        raise ValueError(
            "No readable text could be extracted from the uploaded document. "
            "If this is a scanned image PDF, please upload a text-based PDF or DOCX/TXT file."
        )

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
    }
