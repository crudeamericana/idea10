# Idea10 — Local-First Security Questionnaire & RFP Excel Auto-Filler

**Status:** Approved for v0.1.0 build
**Working Codename:** `Idea10` (centralized in `src/lib/brand.ts` for one-edit rename after beta)
**Date:** 2026-12-25
**Target Platforms:** macOS (Apple Silicon & Intel `.dmg`), Windows (`.msi`/`.exe`), Linux (`.AppImage`/`.deb`), plus Browser Preview fallback

---

## 1. Intent & Why

Enterprise buyers send B2B SaaS startups and SMB vendors messy 50–500-row Excel/CSV security questionnaires (SIG Lite, CAIQ, custom vendor assessments, RFPs) every week. Enterprise automation platforms (Loopio, Responsive, Vanta Questionnaire Automation) charge \$500–\$1,500/month and require uploading confidential security policies, SOC 2 summaries, and prior customer answers to third-party cloud servers.

**Idea10** replaces that subscription with a **free, local-first desktop app** that runs directly on the user's machine:
- Zero cloud uploads required (Ollama / LM Studio local models, or user's own BYOK OpenAI-compatible / Anthropic API key).
- Format-preserving `.xlsx` round-trip editing (preserves original cover sheets, merged headers, styles, borders, widths, formulas, and dropdown DataValidations).
- Verifiable anti-hallucination engine: every answer is grounded in the Company Profile, Verified Answer Bank, or verbatim Evidence Vault excerpts—and refuses to guess when evidence is missing.

## 2. Goals, Non-Goals, & Anti-Goals

### Goals
- Parse messy multi-sheet `.xlsx` and `.csv`/`.tsv` questionnaires with automatic detection of cover sheets, offset header rows (rows 1–25), merged section banners, inline and cross-sheet Excel DataValidation dropdowns, and pre-existing human answers.
- Provide a manual **Columns & Mapping** override dialog with live 12-row preview and instant re-parse.
- Maintain a plain-file local vault (`profile.json`, `evidence/`, `answers/bank.json`, `questionnaires/<id>/`, `exports/`, `.idea10/`).
- Support tiered answering: (1) Instant 0-token Verified Answer Bank reuse, (2) Zero-evidence short-circuit refusing hallucination, (3) Local/BYOK LLM grounded generation with strict dropdown normalization, JSON repair, and citation verification.
- Provide a resilient batch runner with configurable concurrency, Pause/Resume/Cancel, exponential backoff retry, per-row fault isolation, incremental checkpointing, and offline Bank-Only Instant Fill mode.
- Export format-preserving `.xlsx` (with safety policies: Approved Only, Prefix `[DRAFT]`, Leave Flagged Blank, Include All Filled), formula-injection-shielded `.csv`, printable Audit Evidence Pack `.html`, and `.md`.
- Ship a realistic built-in demo workspace (multi-sheet `.xlsx` + Acme Cloud Corp profile + 3 policy docs + 6 verified bank entries) so users can test end-to-end immediately.
- Package as a Tauri v2 desktop app with ad-hoc signed macOS `.dmg` beta releases via GitHub Actions.

### Non-Goals
- Multi-user real-time cloud collaboration or hosted SaaS backend in v0.1.0.
- OCR for scanned image-only PDFs (scanned PDFs surface a clear warning instead of silently failing).
- Live web scraping or autonomous browser agents.

### Anti-Goals
- Fabricating compliance certifications (e.g., claiming ISO 27001 or FedRAMP when absent from vault evidence).
- Corrupting customer-provided Excel formulas, formatting, dropdowns, or cover sheets during export.
- Leaving the user locked into a proprietary binary database.

## 3. Plain-File Vault Layout

```text
<vault-root>/
  profile.json              # Structured Company Security Profile
  evidence/                 # Raw PDF, DOCX, MD, TXT, CSV, prior completed XLSX questionnaires
  answers/
    bank.json               # Verified Q&A Answer Bank entries with freshness/expiry metadata
  questionnaires/
    <id>/
      source.xlsx|csv       # Untouched original uploaded file (preserved verbatim for round-trip export)
      project.json          # Parsed sheets, mappings, rows, answers, citations, gaps, review state
  exports/                  # Saved filled .xlsx, .csv, and Audit Evidence Pack .html/.md exports
  .idea10/
    config.json             # AI provider, endpoint, model, embeddings, concurrency, style, theme
    index.json              # Incremental extracted evidence chunks + optional embeddings
```

In Browser Preview mode (outside Tauri), `VaultBridge` stores binary files in IndexedDB (avoiding `localStorage` quota errors) and JSON/text files in `localStorage`, with an automatic in-memory `Map` fallback for headless tests (`jsdom`).

## 4. Architecture

### Desktop Shell (Tauri v2 + Rust)
- `src-tauri/src/vault.rs`: Canonical path containment (blocks `..`, absolute paths, drive letters, null bytes, symlink escapes) and atomic temp-file renames (`.<name>.idea10.tmp`). Supports text and base64 binary read/write, recursive listing, file/dir delete, source import, and cloud folder detection (iCloud, Dropbox, Google Drive, OneDrive).
- `src-tauri/src/ai_proxy.rs`: SSRF-hardened `http`/`https`-only HTTP client & streaming proxy supporting Ollama, OpenAI-compatible endpoints, and Anthropic (`x-api-key` + `anthropic-version`).
- `src-tauri/src/system.rs`: Hardware profiler (`sysinfo` RAM, CPU cores, free disk, Apple Silicon / NVIDIA VRAM, Ollama install check) powering the 4-tier Guided Model Setup Wizard.
- `src-tauri/src/desktop.rs`: Atomic binary export saving, `http`/`https`-only external URL launch, and sanitized temp HTML printable report launcher.

### Spreadsheet Pipeline (`src/lib/questionnaire/`)
- `exceljsCompat.ts`: Cross-environment `exceljs` loader working cleanly in Vite 8 browser bundle and Vitest Node runtime, plus `extractCellText()` handling richText, formulas, hyperlinks, dates, and error values so `[object Object]` never leaks.
- `csv.ts`: RFC 4180 parser (UTF-8 BOM strip, delimiter auto-detect `,`/`\t`/`;`, multiline quoted cells) and serializer (BOM + formula-injection neutralization prefixing leading `=`, `+`, `-`, `@`, `\t`, `\r` with `'`).
- `detector.ts`: Sheet classification (`Instructions`, `Cover`, `Lists`, `Dropdown` excluded by default), rows 1–25 header row scoring, merged section banner extraction, inline & cross-sheet `dataValidations` resolution, and pre-existing answer detection.
- `parser.ts`: Full workbook/CSV parsing with exact 1-based `excelRow` and target column coordinates, plus live `reparseSheetWithMapping()`.
- `exporter.ts`: Surgical round-trip `.xlsx` writing (loads untouched `source.xlsx`, mutates only mapped output cells), `.csv` export, and XSS-safe `.html` / `.md` Audit Evidence Pack export.

### Evidence, Hybrid RAG, & Answer Bank
- Extractors: `pdfjs-dist` (local bundled worker), `mammoth` (`.docx`), heading-aware `.md`/`.txt`/`.json`, and completed `.xlsx`/`.csv` prior questionnaire Q&A extractor for 1-click bank import.
- RAG: 400-word overlapping chunker (safe on giant unspaced tokens), security-domain Okapi BM25 tokenizer preserving acronyms (`SOC2`, `ISO27001`, `AES-256`, `TLS1.3`, `SSO`, `MFA`, `RBAC`, `GDPR`, `HIPAA`, `RPO`, `RTO`), optional cosine + RRF hybrid fusion, and strict citation verifier/grounder.
- Answer Bank: normalized Jaccard + BM25 + category/entity scoring, expiry tracking (`reviewCycleDays`), dedup-aware upsert on row approval, and bulk import from prior questionnaires.

### AI Client & Resilient Batch Engine
- Providers: `ollama`, `openai-compatible` (LM Studio, OpenAI, Gemini OpenAI endpoint, OpenRouter, vLLM), and `anthropic`.
- `statusNormalizer.ts`: enforces exact Excel dropdown options with safe synonym mapping and `needsReview` flagging on mismatch.
- `responseParser.ts`: Zod v4 schema validation + multi-stage JSON repair (markdown fence stripping, balanced brace extraction, trailing comma cleanup, control-char escaping, conservative fallback).
- `generator.ts`: Tier 1 Bank exact match (≥0.85) → Zero-evidence refusal short-circuit → Grounded LLM call with citation verification.
- `runner.ts`: Concurrency 1–4, Pause/Resume/Cancel, exponential backoff retries on transient errors (`429`, `500`, `502`, `503`, timeout), isolated row errors, incremental checkpoints every 3 completed rows + pause/finish, and offline `bank_only` mode.

## 5. UI Design & Accessibility

**Precision Compliance Ledger** aesthetic:
- Warm-stone light palette & obsidian-slate dark palette via CSS `light-dark()` and `<meta name="color-scheme" content="light dark">` with inline FOUC-prevention script and tri-state theme control in Settings.
- Native `<dialog>` modals (`showModal()`, `closedby="any"` + pointer outside-rect fallback, `overscroll-behavior: contain` on modal & backdrop).
- Semantic responsive `<table>` with sticky `<thead>`, keyboard navigation (`↑`/`↓`, `A` approve, `F` flag), and `container-type: inline-size` adaptive layout.
- Workspace rail (**Questionnaire Grid**, **Evidence Vault**, **Answer Bank**, **Company Profile**), TopBar metrics & batch controls, sticky right **Row Inspector** with verbatim evidence excerpts & SME Hint re-run.

## 6. Verification & Stress-Test Matrix
- Rust unit tests: path traversal, symlink escape, atomic write, binary round-trip, SSRF rejection, `nvidia-smi` parsing, printable filename sanitization.
- Spreadsheet tests: multi-sheet styled `.xlsx` round-trip preserving cover sheet, Row-7 headers, merged banners, formulas, inline & cross-sheet DataValidations, pre-filled answers, CSV edge cases, formula-injection neutralization, 500-row parse/export timing.
- RAG/Bank/Engine tests: acronym preservation, hallucinated citation stripping, expired bank entries, zero-evidence refusal, dropdown normalization, broken JSON repair, 500-row chaos batch test (429 retries, fatal 500s, timeouts, malformed JSON, pause/resume dedup, abort cancel, checkpoints).
- UI tests: React Testing Library end-to-end flows.
- Live browser QA on built `npm run preview` bundle: zero console/page errors, light/dark visual check, sheet switching, instant bank fill, edit + approve to bank, column mapping modal, real `.xlsx` + `.html` export download, CSV upload, and settings dialogs.
- GitHub Actions CI (`frontend` + `rust-tauri`) and macOS beta `.dmg` draft prerelease workflow (`aarch64-apple-darwin` + `x86_64-apple-darwin`).
