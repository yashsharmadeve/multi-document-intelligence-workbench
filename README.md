# Multi-Document Intelligence Workbench

Upload several documents (PDF, TXT/Markdown, CSV, PNG/JPG), describe the analysis you need, and get a
**structured, source-traceable** result: a consolidated summary, a comparison table, a list of discrepancies,
a missing-information report and per-document key–value extraction. Every finding says which document(s)
and which extracted fact(s) support it, and you can click through to the highlighted source text.

![Results](docs/screenshot-results.png)

---

## Quick start

**Requirements:** Node.js ≥ 22.13 (uses the built-in `node:sqlite` module — no native build tools needed), npm ≥ 10. (Python 3 with `reportlab` + `pillow` is only needed to regenerate the sample PDFs/PNG.)

```bash
git clone <this-repo> && cd multi-document-intelligence-workbench
npm install
cp .env.example .env          # optional: adjust limits (no API keys needed)
npm run db:init               # creates server/data/workbench.sqlite (also done automatically on start)
npm run dev                   # API on http://localhost:4000, UI on http://localhost:5173
```

Open http://localhost:5173, drop in the files from `samples/loan-application/`, choose the example prompt
*"Highlight discrepancies in names, addresses, licence details, or revenue figures."* and click **Analyse documents**.

| Command | What it does |
|---|---|
| `npm run dev` | Server (tsx watch) + Vite dev server with `/api` proxy |
| `npm test` | Server test suite (Vitest + Supertest) |
| `npm run typecheck` | Strict type-check of shared, server and client |
| `npm run build && npm start` | Builds the React app; the server then serves it on :4000 |
| `npm run samples` | Regenerates the synthetic PDF/PNG/invalid sample files |

### AI implementation (mocked)

The brief allows "any LLM provider or mocked AI implementation". This project ships a **mocked AI**: a
deterministic, rule-based analyser (`server/src/llm/mockProvider.ts`) — no API key, no external network calls,
no cost, and identical results on every run, which also makes the behaviour fully testable.

It implements the `LlmProvider` interface (`server/src/llm/types.ts`) with the same two steps a real LLM would perform:

* `extractDocument()` — per document: reads `Key: Value` lines, CSV rows, dates and money amounts; maps labels to
  canonical fields (e.g. *Account name* / *Licence holder* → `full_name`); returns facts with verbatim quotes.
* `synthesize()` — across documents: groups facts by field, flags conflicting values, reports fields missing from
  some documents, and writes a consolidated summary.

Its output goes through exactly the same schema validation and grounding as a real model's would. To use a real LLM,
implement `LlmProvider` (prompt the model to return the `RawDocExtraction` / `RawSynthesis` JSON shapes) and return it
from `createLlmProvider()` in `server/src/llm/index.ts` — nothing else in the pipeline changes.

All other settings (upload limits, chunk sizes, OCR switch, CORS) are documented in [`.env.example`](.env.example).

---

## Architecture

```
client/  React + Vite + TypeScript        server/  Node + Express + TypeScript        shared/  API contract (zod + types)
────────────────────────────────          ─────────────────────────────────────────────────────────────────────────────
UploadPanel ─┐                            routes/analyses.ts   multer (memory), validation, error mapping
PromptPanel ─┼─ POST /api/analyses ─────▶ services/analysisService.ts  (orchestrates the pipeline below)
ResultsView ◀┘  (multipart)                │
  ├ Findings                              1 INGEST     pipeline/ingest.ts
  ├ Comparison table                        │  fileValidation.ts  magic bytes + extension, filename sanitising
  ├ Extracted facts                         │  extractors/        pdf (unpdf) · text · csv (csv-parse) · image OCR (tesseract.js)
  ├ Documents                               │  chunking.ts        D1-C1, D1-C2 … addressable sections
  └ SourceViewer ◀─ GET …/documents/D2/text │
HistoryList    ◀─ GET /api/analyses       2 MAP        llm.extractDocument()  — ONE call per document (per window if large)
                                            │          facts{field,label,value,category,quote,chunkId}
                                          3 GROUND     pipeline/grounding.ts — server assigns ids D2-F4, verifies each
                                            │          quote against the extracted text (verified: true/false)
                                          4 REDUCE     llm.synthesize() — sees only the grounded FACTS + doc metadata,
                                            │          never one merged blob of raw text
                                          5 GROUND     comparison cells copied from facts; status computed by the server
                                            │          (normalised numbers/dates/addresses); findings with unknown
                                            │          documents/facts are repaired or dropped with a warning
                                          6 PERSIST    SQLite: analyses, documents, facts, findings
```

**Key design choices**

* **Document boundaries are never lost.** Each file gets a label (`D1`, `D2` …) at ingestion. Text is chunked
  (`D1-C3`), every fact carries its document, chunk and verbatim quote, and every finding must list its documents.
* **Facts vs interpretation are different types.** `ExtractedFact` (`origin: "extracted"`) vs `Finding` and the
  summary (`origin: "ai_interpretation"`). The UI labels them differently, and the comparison table never shows
  model-written values — only values copied from facts.
* **AI output is treated as untrusted.** Whatever the `LlmProvider` returns is validated with zod schemas and then
  *grounded* (ids re-assigned by the server, quotes verified against the text, unknown references removed), so a
  real LLM could be swapped in without weakening these guarantees.
* **Map → reduce handles size.** Large documents are split into windows (`MAX_CHARS_PER_DOCUMENT`) and analysed in
  several passes whose facts are merged; beyond 4 windows the document is flagged `truncated`. The cross-document
  step only receives compact facts, so its prompt stays small regardless of document size.
* **Pluggable.** New format = one `Extractor` + one extension mapping. New LLM = implement `LlmProvider`
  (`extractDocument`, `synthesize`).
* **Shared contract.** `shared/src/index.ts` defines the API types once (zod schemas) for server and client.

### API

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/health` | Liveness + active provider |
| `GET` | `/api/config` | Limits and accepted extensions (used by the UI) |
| `POST` | `/api/analyses` | `multipart/form-data`: `prompt` + `files[]` → `AnalysisResult` (201) |
| `GET` | `/api/analyses` | History list |
| `GET` | `/api/analyses/:id` | Stored result |
| `GET` | `/api/analyses/:id/documents/:label/text` | Extracted text of one document (for the source viewer) |
| `DELETE` | `/api/analyses/:id` | Delete an analysis and its data |

Errors always have the shape `{ "error": { "code", "message", "details?" } }`.

### Database

SQLite via Node's built-in `node:sqlite` (no native add-on to compile); schema in [`server/src/db/schema.sql`](server/src/db/schema.sql), applied
automatically on start (or with `npm run db:init`). Tables: `analyses`, `documents`, `facts`, `findings`.
The full result is also stored as JSON for fast retrieval; facts and findings are normalised for querying.

---

## Sample (synthetic) documents

All data is invented. See [`samples/`](samples):

* `loan-application/` — application form (TXT), bank statement summary (CSV), food business licence (PDF),
  financial statements (PDF), ID card scan (PNG, OCR). Planted issues: name spelled *Ramen* on the bank statement,
  licence number `…0045` vs `…0054`, declared revenue £1.25m vs £1.08m in the accounts, postcode `RV4 7QB` vs `RV4 7QP`,
  different business addresses. "42 Willow St" vs "42 Willow Street" is intentionally *not* a discrepancy.
* `company-comparison/` — two companies' financials (CSV with year columns + TXT).
* `contracts/` — a services agreement (Markdown) for dates/obligations/financial values extraction.
* `invalid/` — a text file renamed to `.pdf`, an empty file, an unsupported `.docx` and binary data named `.csv`.

## Tests

```bash
npm test
```

* `api.test.ts` — end-to-end over HTTP with the mocked AI and an in-memory DB: mixed formats, an invalid file isolated
  as `failed` without breaking the run, planted discrepancies found **and attributed to the right documents**, every
  fact verified, every finding traceable, persistence round-trip, validation errors.
* `grounding.test.ts` — server-side fact ids, quote verification (hallucinated quote → `verified: false`),
  comparison values taken from facts, unknown references removed, untraceable findings dropped.
* `fileValidation.test.ts` — magic-byte checks, unsupported/empty/binary files, path-traversal filenames.
* `ocr.test.ts` — OCR of the sample ID card with bundled (offline) language data.

---

## Completed functionality

- [x] Multiple file upload (drag & drop), up to `MAX_FILES`
- [x] Formats: PDF (text layer), TXT/MD, CSV, PNG/JPG (OCR)
- [x] Free-text analysis instruction with examples
- [x] Independent per-document analysis + collective cross-document analysis
- [x] Comparison table, consolidated summary, discrepancies, missing-information report, key–value extraction
- [x] Provenance on every finding (documents + facts), click-through to highlighted source text
- [x] Clear "Extracted fact" vs "AI interpretation" labelling
- [x] Copy as Markdown / JSON / TSV, per section and whole result
- [x] Graceful handling of unsupported, mismatched, empty, unreadable, password-protected and scanned (no text layer) files
- [x] History of analyses stored in SQLite
- [x] Mocked AI analyser behind a provider interface (no API key required)

## Assumptions

* Documents are small-to-medium business documents (≤ 10 MB, ≤ ~200 pages); analysis is synchronous (one request).
* English-language content (OCR language data bundled for English only).
* Numeric dates are interpreted day-first (`dd/mm/yyyy`), as in the samples.
* A single user / trusted network; there is no authentication in this exercise.

## Known limitations

* `node:sqlite` is still flagged experimental in Node 22, so Node prints an `ExperimentalWarning` on start; it is harmless.

* No authentication/authorisation or multi-tenancy; anyone who can reach the API can see the history.
* Analysis runs inside the HTTP request; with a real LLM, many large files would need a background job.
* Scanned PDFs (no text layer) are rejected with a message rather than OCR'd page by page; upload images instead.
* DOCX/XLSX are not supported.
* Quote verification is a normalised substring match — it proves the text exists in the document, not that the
  model interpreted it correctly.
* Value normalisation (numbers, dates, common address abbreviations) is heuristic; e.g. different currencies are not converted.
* The AI is mocked: it is rule-based, works best on documents with labelled values (`Label: value`, CSV tables),
  and only uses the instruction to decide which kinds of missing information to report — it does not understand
  free-form questions the way an LLM would.
* Prose-only documents yield few facts (only dates and money amounts are picked up from free text).

## Security considerations

* **Files never touch disk**: uploads are held in memory (multer `memoryStorage`), parsed, and discarded. Only the
  extracted text, a SHA-256 hash and metadata are persisted.
* **Validation**: extension allow-list *and* magic-byte/content checks (the browser MIME type is ignored), size and
  count limits, prompt length limits, filename sanitisation (no path components, safe characters only).
* **Per-document isolation**: a malformed file produces a per-document error, not a crash; PDF/OCR parsing runs with
  page/row caps and an OCR timeout; the OCR worker has an error handler so failures cannot crash the process.
* **Prompt-injection hygiene**: document text is wrapped in delimiters, delimiter-like tags are escaped, the system
  prompt states that document content is data, and the model's output is schema-validated and grounded.
* **HTTP hardening**: `helmet` headers, CORS allow-list, rate limiting (stricter on the analysis endpoint), JSON
  body limit, `x-powered-by` disabled, parameterised SQL only, central error handler that never leaks stack traces
  or internal details.
* **Secrets / data egress**: no API keys are needed and document content never leaves the server (the AI is mocked);
  `.env` is git-ignored and `.env.example` contains no secrets.
* **Data**: only synthetic sample data is included.

## How I would productionise it

1. **Real LLM**: add an `LlmProvider` for an approved model (e.g. Azure OpenAI / Vertex AI in the bank's tenancy)
   using JSON-schema structured output, keys from a secrets manager, timeouts/retries, and the existing grounding.
2. **Async jobs**: return `202` + job id; process with a queue (BullMQ/SQS) and workers; stream progress to the UI (SSE).
3. **Storage**: PostgreSQL (schema maps 1:1; add migrations via Prisma/Drizzle) and encrypted object storage (S3 + KMS)
   if originals must be retained, with retention/deletion policies.
4. **Security**: SSO/OIDC auth, per-tenant authorisation on every query, malware scanning (ClamAV) before parsing,
   parsing in a sandboxed worker/container with CPU/memory limits, PII redaction options, audit log.
5. **AI quality**: an evaluation set of labelled synthetic packs (precision/recall of discrepancies), prompt/model
   versioning stored with each result, cost/token tracking, fallback model, caching by document hash.
6. **Scale**: embeddings + retrieval for very large documents instead of windowed passes; page-level OCR for scanned PDFs.
7. **Ops**: structured logging (pino) with request ids, OpenTelemetry tracing, health/readiness probes, Docker image,
   CI pipeline (typecheck, tests, `npm audit`, build), infrastructure as code.
8. **UX**: reviewer workflow (accept/reject findings, comments), export to PDF/XLSX.

---

## AI tools used and personal decisions

**AI development tools used:** Claude (Anthropic) was used as an AI coding assistant to generate code, tests,
sample data and this README.

**Decisions I made personally:**

> _TODO — candidate to complete before submission: describe which architectural and implementation decisions you
> made or directed yourself (e.g. choice of map → reduce with grounding, SQLite, the facts-vs-interpretation split,
> the mock provider for offline testing), what you reviewed or changed, and why._
