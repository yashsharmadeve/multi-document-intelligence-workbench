import { z } from 'zod';
import { CONFIDENCES, FACT_CATEGORIES, FINDING_TYPES, SEVERITIES, type DocumentKind, type ProviderName } from '@workbench/shared';
import type { Chunk } from '../pipeline/types.js';

/* ---------- Raw LLM output schemas (validated before anything is trusted) ---------- */

export const RawFactSchema = z.object({
  field: z.string().min(1).max(80),
  label: z.string().min(1).max(200),
  value: z.string().max(2000),
  category: z.enum(FACT_CATEGORIES).catch('other'),
  quote: z.string().max(2000),
  chunkId: z.string().nullable().optional(),
});

export const RawDocExtractionSchema = z.object({
  documentType: z.string().max(120).default('Unknown'),
  summary: z.string().max(2000).default(''),
  facts: z.array(RawFactSchema).max(300).default([]),
  missingInformation: z.array(z.string().max(300)).max(50).default([]),
});
export type RawDocExtraction = z.infer<typeof RawDocExtractionSchema>;

export const RawSynthesisSchema = z.object({
  summary: z.string().max(6000),
  summaryDocumentLabels: z.array(z.string()).default([]),
  comparisonRows: z
    .array(
      z.object({
        field: z.string().max(80),
        label: z.string().max(200),
        factIds: z.array(z.string()).default([]),
        note: z.string().max(1000).nullable().optional(),
      }),
    )
    .max(200)
    .default([]),
  findings: z
    .array(
      z.object({
        type: z.enum(FINDING_TYPES).catch('insight'),
        severity: z.enum(SEVERITIES).catch('info'),
        title: z.string().max(300),
        description: z.string().max(3000),
        confidence: z.enum(CONFIDENCES).catch('medium'),
        documentLabels: z.array(z.string()).default([]),
        factIds: z.array(z.string()).default([]),
      }),
    )
    .max(200)
    .default([]),
});
export type RawSynthesis = z.infer<typeof RawSynthesisSchema>;

/* ---------- Provider inputs ---------- */

export interface DocExtractionInput {
  instruction: string;
  documentLabel: string;
  filename: string;
  kind: DocumentKind;
  chunks: Chunk[];
  /** 1-based pass number when a large document is analysed in several windows. */
  pass: { index: number; total: number };
}

export interface SynthesisFactInput {
  id: string;
  documentLabel: string;
  field: string;
  label: string;
  value: string;
  category: string;
}

export interface SynthesisInput {
  instruction: string;
  documents: {
    label: string;
    filename: string;
    status: 'processed' | 'failed';
    documentType: string | null;
    summary: string | null;
    missingInformation: string[];
    error: string | null;
  }[];
  facts: SynthesisFactInput[];
}

/** Every LLM backend implements the same two steps: map (per document) and reduce (across documents). */
export interface LlmProvider {
  readonly name: ProviderName;
  readonly model: string;
  extractDocument(input: DocExtractionInput): Promise<RawDocExtraction>;
  synthesize(input: SynthesisInput): Promise<RawSynthesis>;
}
