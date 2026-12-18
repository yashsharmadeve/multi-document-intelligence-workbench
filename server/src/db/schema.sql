-- Multi-Document Intelligence Workbench — SQLite schema
-- Raw uploaded files are NOT stored. Only metadata, a SHA-256 hash and the extracted text are persisted.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS analyses (
  id            TEXT PRIMARY KEY,                -- UUID
  prompt        TEXT NOT NULL,
  status        TEXT NOT NULL CHECK (status IN ('completed', 'failed')),
  provider      TEXT NOT NULL,                   -- AI backend that produced the result (currently 'mock')
  model         TEXT NOT NULL,
  created_at    TEXT NOT NULL,                   -- ISO-8601
  duration_ms   INTEGER,
  error         TEXT,
  result_json   TEXT                             -- full AnalysisResult (shared contract) for fast retrieval
);

CREATE INDEX IF NOT EXISTS idx_analyses_created_at ON analyses (created_at DESC);

CREATE TABLE IF NOT EXISTS documents (
  id              TEXT PRIMARY KEY,              -- UUID
  analysis_id     TEXT NOT NULL REFERENCES analyses (id) ON DELETE CASCADE,
  label           TEXT NOT NULL,                 -- D1, D2 … (provenance reference)
  original_name   TEXT NOT NULL,                 -- sanitised filename
  mime_type       TEXT NOT NULL,
  kind            TEXT CHECK (kind IN ('pdf', 'text', 'csv', 'image')),
  size_bytes      INTEGER NOT NULL,
  sha256          TEXT NOT NULL,
  status          TEXT NOT NULL CHECK (status IN ('processed', 'failed')),
  error           TEXT,
  char_count      INTEGER NOT NULL DEFAULT 0,
  chunk_count     INTEGER NOT NULL DEFAULT 0,
  truncated       INTEGER NOT NULL DEFAULT 0,
  extracted_text  TEXT,
  UNIQUE (analysis_id, label)
);

CREATE INDEX IF NOT EXISTS idx_documents_analysis ON documents (analysis_id);

-- Facts: grounded values extracted from exactly one document.
CREATE TABLE IF NOT EXISTS facts (
  analysis_id     TEXT NOT NULL REFERENCES analyses (id) ON DELETE CASCADE,
  fact_id         TEXT NOT NULL,                 -- D1-F3
  document_label  TEXT NOT NULL,
  field           TEXT NOT NULL,
  label           TEXT NOT NULL,
  value           TEXT NOT NULL,
  category        TEXT NOT NULL,
  quote           TEXT NOT NULL,
  chunk_id        TEXT,
  verified        INTEGER NOT NULL,
  PRIMARY KEY (analysis_id, fact_id)
);

CREATE INDEX IF NOT EXISTS idx_facts_field ON facts (analysis_id, field);

-- Findings: AI interpretation across documents, with provenance.
CREATE TABLE IF NOT EXISTS findings (
  analysis_id      TEXT NOT NULL REFERENCES analyses (id) ON DELETE CASCADE,
  finding_id       TEXT NOT NULL,
  type             TEXT NOT NULL,
  severity         TEXT NOT NULL,
  confidence       TEXT NOT NULL,
  title            TEXT NOT NULL,
  description      TEXT NOT NULL,
  document_labels  TEXT NOT NULL,                -- JSON array
  fact_ids         TEXT NOT NULL,                -- JSON array
  PRIMARY KEY (analysis_id, finding_id)
);
