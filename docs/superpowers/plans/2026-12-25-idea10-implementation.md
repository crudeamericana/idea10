# Idea10 Implementation Plan

> **Status:** Active Execution
> **Spec:** `docs/superpowers/specs/2026-12-25-idea10-security-questionnaire-design.md`

**Goal:** Build and ship **Idea10** (`v0.1.0-beta.1`), a sleek, resilient, local-first Security Questionnaire & RFP Excel Auto-Filler desktop app (Tauri v2 + React 19 + TypeScript + Tailwind CSS v4 + Rust) with format-preserving `.xlsx` export, Verified Answer Bank, anti-hallucination evidence grounding, chaos stress tests, live QA, and macOS `.dmg` beta release.

## Global Constraints
- Working codename centralized in `src/lib/brand.ts` (`Idea10`).
- Plain-file vault layout matching Ducipont/Yarn/Billet (`profile.json`, `evidence/`, `answers/bank.json`, `questionnaires/<id>/`, `exports/`, `.idea10/`).
- Browser preview fallback uses IndexedDB for binaries and `localStorage` for JSON/text (in-memory fallback in `jsdom`).
- Modern Web Guidance: native `<dialog>` (`showModal()`, `closedby="any"` fallback, scroll containment), `<meta name="color-scheme" content="light dark">` + `light-dark()` tokens, semantic responsive `<table>` with sticky headers and container queries.
- Aesthetic: Precision Compliance Ledger (warm-stone light / obsidian-slate dark, 1px hairlines, tabular mono metadata, semantic status colors).

## Review Focus (Key Failure Modes Pinned by Tests)
1. **`exceljs` browser bundling in Vite 8** — verified by live `npm run build` + `npm run preview` browser export test, not only Node/Vitest.
2. **Cross-sheet Excel DataValidation formulas** (`'Lists'!$A$2:$A$6`) and inline comma strings — pinned in detector tests.
3. **Rich cell value objects** (`richText`, `{ formula, result }`, `{ text, hyperlink }`, `Date`, error objects) — normalized by `extractCellText()` so `[object Object]` never leaks.
4. **CSV formula injection & malformed quotes** — neutralized on export (`'=` etc.) and parsed cleanly via RFC 4180 parser.
5. **500-row batch resilience** — transient 429/timeout retries, fatal 500 isolation, broken small-model JSON repair, mid-run pause/resume dedup, abort cancel, and zero-evidence refusal.

## Phases
- [x] **Step 1:** Design spec & implementation plan docs
- [ ] **Step 2:** Project scaffold, dependencies, Vite/Vitest config, app icons
- [ ] **Step 3:** Hardened Rust Tauri v2 backend (`vault.rs`, `ai_proxy.rs`, `system.rs`, `desktop.rs`, tests)
- [ ] **Step 4:** Spreadsheet ingestion, heuristic detector, and format-preserving `.xlsx`/`.csv`/`.html`/`.md` exporter + tests
- [ ] **Step 5:** Evidence extractors, security-domain Hybrid RAG, citation verifier, and Verified Answer Bank + tests
- [ ] **Step 6:** Local + BYOK AI client (Ollama, OpenAI-compatible, Anthropic), hardware profiler, anti-hallucination generator, and resilient `BatchRunner` + 500-row chaos tests
- [ ] **Step 7:** `VaultBridge` (Tauri + IndexedDB/localStorage), `VaultManager`, and realistic multi-sheet `.xlsx` Demo Workspace + tests
- [ ] **Step 8:** Sleek industrial-editorial React UI (`TopBar`, `WorkspaceRail`, `QuestionnaireGridView`, `RowInspector`, dialogs, views) + UI tests
- [ ] **Step 9:** Full build/test check, live browser QA on production bundle (light/dark, interactive flows, real downloads), break-it & fix-it pass
- [ ] **Step 10:** CI/CD workflows, `README.md`, push to `origin/main`, verify CI green, trigger macOS `.dmg` beta release
