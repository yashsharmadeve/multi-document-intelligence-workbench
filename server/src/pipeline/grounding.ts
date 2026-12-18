/**
 * Grounding = turning untrusted LLM output into trusted, traceable results.
 *
 *  - Fact ids are assigned by the server, not the model.
 *  - Every quote is checked against the document's extracted text (`verified`).
 *  - Comparison values are copied from facts, so the table never contains generated values.
 *  - Findings that reference unknown documents/facts are repaired or dropped, with a warning.
 */
import type {
  ComparisonRow,
  DocumentAnalysis,
  ExtractedFact,
  Finding,
} from '@workbench/shared';
import type { IngestedDocument } from './types.js';
import type { RawDocExtraction, RawSynthesis } from '../llm/types.js';
import { normaliseValue, quoteAppearsIn } from './normalise.js';
import { toSnakeCase } from '../llm/vocabulary.js';

export function groundDocumentExtraction(doc: IngestedDocument, raw: RawDocExtraction): DocumentAnalysis {
  const validChunkIds = new Set(doc.chunks.map((c) => c.id));
  const facts: ExtractedFact[] = raw.facts
    .filter((f) => f.value.trim().length > 0)
    .map((f, i) => {
      // Locate the quote: trust the model's chunkId only if the quote is really in that chunk.
      const claimed = f.chunkId && validChunkIds.has(f.chunkId) ? doc.chunks.find((c) => c.id === f.chunkId) : undefined;
      const chunk =
        (claimed && quoteAppearsIn(f.quote, claimed.text) ? claimed : undefined) ??
        doc.chunks.find((c) => quoteAppearsIn(f.quote, c.text));
      const verified = chunk !== undefined || quoteAppearsIn(f.quote, doc.text);
      return {
        id: `${doc.label}-F${i + 1}`,
        documentLabel: doc.label,
        field: toSnakeCase(f.field),
        label: f.label,
        value: f.value.trim(),
        category: f.category,
        quote: f.quote.trim(),
        chunkId: chunk?.id ?? (claimed ? claimed.id : null),
        verified,
        origin: 'extracted' as const,
      };
    });

  return {
    documentLabel: doc.label,
    documentType: raw.documentType || 'Unknown',
    summary: raw.summary,
    facts,
    missingInformation: raw.missingInformation,
  };
}

/** Merge per-window extractions of one large document into a single raw extraction. */
export function mergeWindowExtractions(parts: RawDocExtraction[]): RawDocExtraction {
  if (parts.length === 1) return parts[0]!;
  const seen = new Set<string>();
  const facts = parts.flatMap((p) => p.facts).filter((f) => {
    const key = `${toSnakeCase(f.field)}|${normaliseValue(f.value)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  // Something is only "missing" if no window found it.
  const sets = parts.map((p) => new Set(p.missingInformation.map((m) => m.toLowerCase())));
  const missingInformation = parts[0]!.missingInformation.filter((m) => sets.every((s) => s.has(m.toLowerCase())));
  return {
    documentType: parts[0]!.documentType,
    summary: parts.map((p) => p.summary).filter(Boolean).join(' '),
    facts,
    missingInformation,
  };
}

function rowStatus(cells: ComparisonRow['cells']): ComparisonRow['status'] {
  const withValue = cells.filter((c) => c.value !== null);
  if (withValue.length < 2) return 'single_source';
  const keys = new Set(
    withValue.flatMap((c) => c.factIds.length ? c.value!.split(' ; ').map(normaliseValue) : []),
  );
  if (keys.size > 1) return 'inconsistent';
  return withValue.length === cells.length ? 'consistent' : 'partial';
}

/**
 * Build the comparison table. Rows proposed by the model only choose WHICH facts belong together;
 * cell values always come from the facts. Fields that appear in ≥2 documents but were not
 * grouped by the model are added automatically.
 */
export function buildComparison(
  rawRows: RawSynthesis['comparisonRows'],
  facts: ExtractedFact[],
  processedLabels: string[],
  warnings: string[],
): ComparisonRow[] {
  const factById = new Map(facts.map((f) => [f.id, f]));
  const used = new Set<string>();
  const rows: ComparisonRow[] = [];

  const makeRow = (field: string, label: string, rowFacts: ExtractedFact[], note: string | null): ComparisonRow => {
    const cells = processedLabels.map((doc) => {
      const fs = rowFacts.filter((f) => f.documentLabel === doc);
      return {
        documentLabel: doc,
        value: fs.length ? [...new Set(fs.map((f) => f.value))].join(' ; ') : null,
        factIds: fs.map((f) => f.id),
      };
    });
    return { field, label, cells, status: rowStatus(cells), note };
  };

  let unknownRefs = 0;
  for (const r of rawRows) {
    const rowFacts = r.factIds.map((id) => factById.get(id)).filter((f): f is ExtractedFact => {
      if (!f) unknownRefs++;
      return f !== undefined;
    });
    if (rowFacts.length === 0) continue;
    rowFacts.forEach((f) => used.add(f.id));
    rows.push(makeRow(toSnakeCase(r.field), r.label, rowFacts, r.note?.trim() ? r.note.trim() : null));
  }
  if (unknownRefs) warnings.push(`${unknownRefs} comparison reference(s) to unknown facts were ignored.`);

  // Auto-align remaining facts that share a canonical field across documents.
  const byField = new Map<string, ExtractedFact[]>();
  for (const f of facts) if (!used.has(f.id)) byField.set(f.field, [...(byField.get(f.field) ?? []), f]);
  for (const [field, fs] of byField) {
    if (new Set(fs.map((f) => f.documentLabel)).size >= 2 && !rows.some((r) => r.field === field)) {
      rows.push(makeRow(field, fs[0]!.label, fs, null));
    }
  }

  const order = { inconsistent: 0, partial: 1, consistent: 2, single_source: 3 } as const;
  return rows.sort((a, b) => order[a.status] - order[b.status]);
}

/** Validate provenance on findings: unknown ids are removed; a finding with no valid document is dropped. */
export function groundFindings(
  rawFindings: RawSynthesis['findings'],
  facts: ExtractedFact[],
  allLabels: string[],
  warnings: string[],
): Finding[] {
  const factById = new Map(facts.map((f) => [f.id, f]));
  const labelSet = new Set(allLabels);
  const out: Finding[] = [];
  let dropped = 0;
  let cleaned = 0;

  for (const raw of rawFindings) {
    const factIds = raw.factIds.filter((id) => factById.has(id));
    const fromFacts = factIds.map((id) => factById.get(id)!.documentLabel);
    const declared = raw.documentLabels.map((l) => l.trim().toUpperCase()).filter((l) => labelSet.has(l));
    if (factIds.length !== raw.factIds.length || declared.length !== raw.documentLabels.length) cleaned++;
    const documentLabels = [...new Set([...declared, ...fromFacts])].sort(
      (a, b) => Number(a.slice(1)) - Number(b.slice(1)),
    );
    if (documentLabels.length === 0) {
      dropped++;
      continue;
    }
    out.push({
      id: `FND-${out.length + 1}`,
      type: raw.type,
      severity: raw.severity,
      title: raw.title.trim(),
      description: raw.description.trim(),
      confidence: raw.confidence,
      documentLabels,
      factIds,
      origin: 'ai_interpretation',
    });
  }
  if (cleaned) warnings.push(`${cleaned} finding(s) referenced unknown documents or facts; those references were removed.`);
  if (dropped) warnings.push(`${dropped} finding(s) were discarded because they could not be traced to any document.`);

  const sev = { high: 0, medium: 1, low: 2, info: 3 } as const;
  return out.sort((a, b) => sev[a.severity] - sev[b.severity]);
}
