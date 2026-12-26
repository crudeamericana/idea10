# Idea10 *(Working Codename)*

*Local-first security questionnaire & RFP Excel auto-filler.*

**Idea10** is a free, open-source, local-first desktop app built with **Tauri v2**, **React 19**, **TypeScript**, and **Tailwind CSS v4** — matching the Ducipont plain-file vault architecture (**Yarn** / **Billet**). It replaces \$500–\$1,500/mo enterprise questionnaire automation SaaS tools with a fast local workspace powered by **Ollama**, **LM Studio**, **OpenAI-compatible**, or **Anthropic BYOK** models.

## Key Capabilities

- **Messy Enterprise Spreadsheet Ingestion (`.xlsx`, `.csv`, `.tsv`):** Automatically classifies cover/instructions/lookup sheets, finds offset header rows (rows 1–25), extracts merged section banners, resolves **inline & cross-sheet Excel DataValidation dropdowns** (`'Lists'!$A$2:$A$5`), preserves pre-existing human answers, and offers a live **Columns & Mapping** override dialog.
- **Format-Preserving Round-Trip Export:** Loads your untouched `source.xlsx` and updates **only** the mapped output cells (`Status`, `Answer`, `Evidence`). Cover sheets, formulas, styles, column widths, merged headers, and dropdown validations remain intact. Includes export safety policies (*Prefix `[DRAFT]` / `[NEEDS REVIEW]`*, *Approved only*, *Leave flagged blank*, *Include all*), formula-injection-shielded `.csv`, XSS-safe printable **Audit Evidence Pack (`.html` / PDF)**, and Markdown summary exports.
- **3-Tier Anti-Hallucination Engine:**
  1. **Instant Verified Answer Bank Reuse (0 LLM calls):** High-similarity non-expired bank matches fill immediately in milliseconds, including offline **Instant Bank Fill** mode.
  2. **Zero-Evidence Refusal Short-Circuit:** When the vault has no matching policy excerpt, profile fact, or bank entry, Idea10 refuses to guess and flags the row `Needs Review`.
  3. **Grounded Local / BYOK Generation:** Security-domain Okapi BM25 (+ optional embeddings/RRF) retrieves verbatim excerpts, normalizes dropdown statuses, repairs malformed small-model JSON, and strips hallucinated citation IDs.
- **Resilient Batch Runner:** Configurable concurrency (1–4), Pause/Resume/Stop, exponential backoff retry on transient `429`/`5xx`/timeouts, isolated per-row fault handling, and incremental checkpoint persistence.
- **Prior Questionnaire Importer:** Drop a previously completed `.xlsx`/`.csv` into the Evidence Vault or Answer Bank to extract Q&A pairs directly into `answers/bank.json`.

## Plain-File Vault Storage

No proprietary binary database and zero lock-in:

```text
<vault-root>/
  profile.json              # Structured Company Security Profile ([P1])
  evidence/                 # Raw PDFs, DOCX, MD, TXT, JSON, CSV, prior XLSX
  answers/
    bank.json               # Verified reusable Q&A Answer Bank
  questionnaires/
    <id>/
      source.xlsx|csv       # Untouched original uploaded file
      project.json          # Parsed grid, mappings, drafts, citations, review states
  exports/                  # Optional saved exports
  .idea10/
    config.json             # AI provider, endpoint, model, concurrency, theme
    index.json              # Extracted evidence chunks & optional embeddings
```

All working branding is centralized in [`src/lib/brand.ts`](src/lib/brand.ts) so renaming after beta testing requires a single edit.

## Prerequisites

- **Node.js 22+** and **npm**
- **Rust / Cargo** + platform Tauri v2 dependencies (for desktop builds)
  - Ubuntu/Debian: `libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev libayatana-appindicator3-dev libssl-dev patchelf`
- **Ollama** (recommended local runtime), LM Studio, or a BYOK OpenAI-compatible / Anthropic API key

## Commands

```bash
# Install dependencies
npm install

# Run frontend in browser preview mode (auto-seeds Sample Enterprise Workspace via IndexedDB + localStorage)
npm run dev

# Run native Tauri v2 desktop app
npm run tauri dev

# Run unit, integration, round-trip, and 500-row chaos stress tests
npm test

# Typecheck & build production web bundle
npm run build

# Run Rust backend security tests & check
cd src-tauri && cargo test && cargo check
```

## macOS Beta Install (Ad-Hoc Signed)

Release builds are generated automatically via [`.github/workflows/release.yml`](.github/workflows/release.yml) for Apple Silicon (`aarch64-apple-darwin`) and Intel (`x86_64-apple-darwin`). After dragging **Idea10.app** into `/Applications`, if macOS shows a Gatekeeper warning about an unidentified developer, **Right-click `Idea10.app` → Open**, or run:

```bash
xattr -cr /Applications/Idea10.app
```

## Security & Hardening

- **Rust Vault I/O (`src-tauri/src/vault.rs`):** Canonical path containment blocking `..`, absolute paths, Windows drive letters, null bytes, and symlink escapes; atomic temp-file renames (`.<file>.idea10.tmp`).
- **SSRF-Hardened AI Proxy (`src-tauri/src/ai_proxy.rs`):** Restricts outbound requests to `http`/`https` schemes only.
- **CSV & HTML Export Safety:** CWE-1236 formula-injection neutralization (`'=` etc.) and strict HTML entity escaping across Audit Evidence Packs.