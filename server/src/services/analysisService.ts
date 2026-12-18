import { randomUUID } from 'node:crypto';
import type { AnalysisResult, DocumentAnalysis, DocumentSummary } from '@workbench/shared';
import type { LlmProvider } from '../llm/types.js';
import type { IngestedDocument, UploadedFile } from '../pipeline/types.js';
import { ingestDocuments, type IngestOptions } from '../pipeline/ingest.js';
import { groupChunksIntoWindows } from '../pipeline/chunking.js';
import { buildComparison, groundDocumentExtraction, groundFindings, mergeWindowExtractions } from '../pipeline/grounding.js';
import { mapWithConcurrency } from '../utils/concurrency.js';
import { AppError, ValidationError } from '../utils/errors.js';
import type { AnalysisRepository } from './analysisRepository.js';

export interface AnalysisServiceOptions extends IngestOptions {
  maxCharsPerDocument: number;
  /** Max number of LLM passes for one large document; beyond this the document is marked truncated. */
  maxWindowsPerDocument?: number;
  llmConcurrency?: number;
}

/**
 * Orchestrates the pipeline:
 *   1. ingest   — validate, extract text, chunk (per document, failures isolated)
 *   2. map      — analyse each document INDEPENDENTLY (facts + quotes + chunk ids)
 *   3. ground   — assign fact ids, verify quotes against source text
 *   4. reduce   — compare documents COLLECTIVELY using only the grounded facts
 *   5. ground   — validate provenance of findings, build comparison table from facts
 *   6. persist
 */
export class AnalysisService {
  constructor(
    private readonly llm: LlmProvider,
    private readonly repo: AnalysisRepository,
    private readonly opts: AnalysisServiceOptions,
  ) {}

  async analyse(prompt: string, files: UploadedFile[]): Promise<AnalysisResult> {
    const started = Date.now();
    const analysisId = randomUUID();
    const createdAt = new Date().toISOString();
    const warnings: string[] = [];

    const docs = await ingestDocuments(files, this.opts);
    const processed = docs.filter((d) => d.status === 'processed');
    for (const d of docs.filter((d) => d.status === 'failed')) warnings.push(`${d.label} (${d.filename}) was skipped: ${d.error}`);

    if (processed.length === 0) {
      const err = 'None of the uploaded documents could be read.';
      this.repo.saveFailed({ analysisId, prompt, provider: this.llm.name, model: this.llm.model, createdAt, durationMs: Date.now() - started, error: err, docs });
      throw new ValidationError(err, { documents: docs.map(toSummary) });
    }

    try {
      // 2–3. Independent, per-document analysis (map)
      const perDocument = await mapWithConcurrency(processed, this.opts.llmConcurrency ?? 3, (doc) =>
        this.analyseOneDocument(prompt, doc),
      );
      const facts = perDocument.flatMap((d) => d.facts);
      const unverified = facts.filter((f) => !f.verified).length;
      if (unverified) warnings.push(`${unverified} extracted fact(s) have quotes that could not be matched to the source text — treat with caution.`);
      for (const d of processed) if (d.truncated) warnings.push(`${d.label} (${d.filename}) is very large; only part of it was analysed.`);

      // 4. Cross-document analysis (reduce) — sees facts + metadata only, never merged raw text
      const analysisByLabel = new Map(perDocument.map((a) => [a.documentLabel, a]));
      const synthesis = await this.llm.synthesize({
        instruction: prompt,
        documents: docs.map((d) => {
          const a = analysisByLabel.get(d.label);
          return {
            label: d.label,
            filename: d.filename,
            status: d.status,
            documentType: a?.documentType ?? null,
            summary: a?.summary ?? null,
            missingInformation: a?.missingInformation ?? [],
            error: d.error,
          };
        }),
        facts: facts.map((f) => ({ id: f.id, documentLabel: f.documentLabel, field: f.field, label: f.label, value: f.value, category: f.category })),
      });

      // 5. Ground the cross-document output
      const allLabels = docs.map((d) => d.label);
      const processedLabels = processed.map((d) => d.label);
      const comparison = buildComparison(synthesis.comparisonRows, facts, processedLabels, warnings);
      const findings = groundFindings(synthesis.findings, facts, allLabels, warnings);
      const summaryLabels = synthesis.summaryDocumentLabels.map((l) => l.toUpperCase()).filter((l) => allLabels.includes(l));

      const result: AnalysisResult = {
        analysisId,
        prompt,
        provider: this.llm.name,
        model: this.llm.model,
        createdAt,
        durationMs: Date.now() - started,
        documents: docs.map(toSummary),
        perDocument,
        comparison,
        findings,
        summary: {
          text: synthesis.summary,
          documentLabels: summaryLabels.length ? summaryLabels : processedLabels,
          origin: 'ai_interpretation',
        },
        warnings,
      };

      this.repo.saveCompleted(result, docs);
      return result;
    } catch (err) {
      const message = err instanceof AppError ? err.message : 'Analysis failed unexpectedly.';
      if (!(err instanceof AppError)) console.error('[analysis] unexpected error', err);
      this.repo.saveFailed({ analysisId, prompt, provider: this.llm.name, model: this.llm.model, createdAt, durationMs: Date.now() - started, error: message, docs });
      throw err;
    }
  }

  /** Analyse one document; large documents are processed in several windows and merged. */
  private async analyseOneDocument(prompt: string, doc: IngestedDocument): Promise<DocumentAnalysis> {
    const maxWindows = this.opts.maxWindowsPerDocument ?? 4;
    let windows = groupChunksIntoWindows(doc.chunks, this.opts.maxCharsPerDocument);
    if (windows.length > maxWindows) {
      doc.truncated = true;
      doc.warnings.push(`Only the first ${maxWindows} of ${windows.length} sections were analysed (document too large).`);
      windows = windows.slice(0, maxWindows);
    }
    const parts = [];
    for (const [i, chunks] of windows.entries()) {
      parts.push(
        await this.llm.extractDocument({
          instruction: prompt,
          documentLabel: doc.label,
          filename: doc.filename,
          kind: doc.kind!,
          chunks,
          pass: { index: i + 1, total: windows.length },
        }),
      );
    }
    return groundDocumentExtraction(doc, mergeWindowExtractions(parts));
  }
}

export function toSummary(d: IngestedDocument): DocumentSummary {
  return {
    label: d.label,
    filename: d.filename,
    mimeType: d.mimeType,
    kind: d.kind,
    sizeBytes: d.sizeBytes,
    sha256: d.sha256,
    status: d.status,
    error: d.error,
    charCount: d.text.length,
    chunkCount: d.chunks.length,
    truncated: d.truncated,
    warnings: d.warnings,
  };
}
