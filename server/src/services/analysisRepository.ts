import type { AnalysisListItem, AnalysisResult } from '@workbench/shared';
import { AnalysisResultSchema } from '@workbench/shared';
import type { Db } from '../db/database.js';
import type { IngestedDocument } from '../pipeline/types.js';
import { randomUUID } from 'node:crypto';

/** All SQL lives here. Parameterised statements only. */
export class AnalysisRepository {
  constructor(private readonly db: Db) {}

  saveCompleted(result: AnalysisResult, docs: IngestedDocument[]): void {
    const tx = this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO analyses (id, prompt, status, provider, model, created_at, duration_ms, error, result_json)
           VALUES (?, ?, 'completed', ?, ?, ?, ?, NULL, ?)`,
        )
        .run(result.analysisId, result.prompt, result.provider, result.model, result.createdAt, result.durationMs, JSON.stringify(result));

      this.insertDocuments(result.analysisId, docs);

      const insertFact = this.db.prepare(
        `INSERT INTO facts (analysis_id, fact_id, document_label, field, label, value, category, quote, chunk_id, verified)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const d of result.perDocument)
        for (const f of d.facts)
          insertFact.run(result.analysisId, f.id, f.documentLabel, f.field, f.label, f.value, f.category, f.quote, f.chunkId, f.verified ? 1 : 0);

      const insertFinding = this.db.prepare(
        `INSERT INTO findings (analysis_id, finding_id, type, severity, confidence, title, description, document_labels, fact_ids)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const f of result.findings)
        insertFinding.run(result.analysisId, f.id, f.type, f.severity, f.confidence, f.title, f.description, JSON.stringify(f.documentLabels), JSON.stringify(f.factIds));
    });
    tx();
  }

  saveFailed(args: { analysisId: string; prompt: string; provider: string; model: string; createdAt: string; durationMs: number; error: string; docs: IngestedDocument[] }): void {
    const tx = this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO analyses (id, prompt, status, provider, model, created_at, duration_ms, error, result_json)
           VALUES (?, ?, 'failed', ?, ?, ?, ?, ?, NULL)`,
        )
        .run(args.analysisId, args.prompt, args.provider, args.model, args.createdAt, args.durationMs, args.error);
      this.insertDocuments(args.analysisId, args.docs);
    });
    tx();
  }

  private insertDocuments(analysisId: string, docs: IngestedDocument[]) {
    const stmt = this.db.prepare(
      `INSERT INTO documents (id, analysis_id, label, original_name, mime_type, kind, size_bytes, sha256, status, error,
                              char_count, chunk_count, truncated, extracted_text)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const d of docs)
      stmt.run(randomUUID(), analysisId, d.label, d.filename, d.mimeType, d.kind, d.sizeBytes, d.sha256, d.status, d.error, d.text.length, d.chunks.length, d.truncated ? 1 : 0, d.text || null);
  }

  get(analysisId: string): AnalysisResult | null {
    const row = this.db.prepare(`SELECT result_json FROM analyses WHERE id = ? AND status = 'completed'`).get(analysisId) as
      | { result_json: string }
      | undefined;
    if (!row) return null;
    return AnalysisResultSchema.parse(JSON.parse(row.result_json));
  }

  list(limit = 50): AnalysisListItem[] {
    const rows = this.db
      .prepare(
        `SELECT a.id, a.prompt, a.provider, a.status, a.created_at,
                (SELECT COUNT(*) FROM documents d WHERE d.analysis_id = a.id) AS document_count,
                (SELECT COUNT(*) FROM findings f WHERE f.analysis_id = a.id) AS finding_count
         FROM analyses a ORDER BY a.created_at DESC LIMIT ?`,
      )
      .all(limit) as {
      id: string; prompt: string; provider: 'gemini' | 'mock'; status: 'completed' | 'failed'; created_at: string; document_count: number; finding_count: number;
    }[];
    return rows.map((r) => ({
      analysisId: r.id,
      prompt: r.prompt,
      provider: r.provider,
      status: r.status,
      createdAt: r.created_at,
      documentCount: r.document_count,
      findingCount: r.finding_count,
    }));
  }

  getDocumentText(analysisId: string, label: string): { filename: string; text: string } | null {
    const row = this.db
      .prepare(`SELECT original_name, extracted_text FROM documents WHERE analysis_id = ? AND label = ?`)
      .get(analysisId, label) as { original_name: string; extracted_text: string | null } | undefined;
    return row ? { filename: row.original_name, text: row.extracted_text ?? '' } : null;
  }

  delete(analysisId: string): boolean {
    return this.db.prepare(`DELETE FROM analyses WHERE id = ?`).run(analysisId).changes > 0;
  }
}
