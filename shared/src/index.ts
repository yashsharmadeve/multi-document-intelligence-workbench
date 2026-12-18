/**
 * The API contract shared by server and client.
 *
 * Two kinds of output are deliberately kept apart:
 *  - FACTS (origin: "extracted")       — values pulled out of a single document, each with a
 *                                         verbatim quote that the server checks against the source text.
 *  - FINDINGS (origin: "ai_interpretation") — conclusions drawn by comparing facts across documents.
 *                                         They must cite the documents/facts they rely on.
 */
import { z } from 'zod';

/* ------------------------------------------------------------------ */
/* Enumerations                                                       */
/* ------------------------------------------------------------------ */

export const DOCUMENT_KINDS = ['pdf', 'text', 'csv', 'image'] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export const DOCUMENT_STATUSES = ['processed', 'failed'] as const;
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number];

export const FACT_CATEGORIES = [
  'identity',
  'address',
  'date',
  'financial',
  'licence',
  'obligation',
  'contact',
  'other',
] as const;
export type FactCategory = (typeof FACT_CATEGORIES)[number];

export const FINDING_TYPES = ['discrepancy', 'missing_information', 'insight', 'risk'] as const;
export type FindingType = (typeof FINDING_TYPES)[number];

export const SEVERITIES = ['high', 'medium', 'low', 'info'] as const;
export type Severity = (typeof SEVERITIES)[number];

export const CONFIDENCES = ['high', 'medium', 'low'] as const;
export type Confidence = (typeof CONFIDENCES)[number];

export const PROVIDERS = ['gemini', 'mock'] as const;
export type ProviderName = (typeof PROVIDERS)[number];

/** Short, human-friendly document reference used everywhere for provenance: D1, D2 … */
export const DocumentLabelSchema = z.string().regex(/^D\d+$/);
export type DocumentLabel = z.infer<typeof DocumentLabelSchema>;

/* ------------------------------------------------------------------ */
/* Documents                                                          */
/* ------------------------------------------------------------------ */

export const DocumentSummarySchema = z.object({
  label: DocumentLabelSchema,
  filename: z.string(),
  mimeType: z.string(),
  kind: z.enum(DOCUMENT_KINDS).nullable(),
  sizeBytes: z.number().int().nonnegative(),
  sha256: z.string(),
  status: z.enum(DOCUMENT_STATUSES),
  error: z.string().nullable(),
  charCount: z.number().int().nonnegative(),
  chunkCount: z.number().int().nonnegative(),
  /** True when only part of a large document could be analysed. */
  truncated: z.boolean(),
  warnings: z.array(z.string()),
});
export type DocumentSummary = z.infer<typeof DocumentSummarySchema>;

/* ------------------------------------------------------------------ */
/* Facts — extracted from ONE document                                */
/* ------------------------------------------------------------------ */

export const ExtractedFactSchema = z.object({
  /** e.g. "D2-F4" — unique within an analysis. */
  id: z.string(),
  documentLabel: DocumentLabelSchema,
  /** Canonical snake_case key so facts can be aligned across documents, e.g. "applicant_name". */
  field: z.string(),
  /** Human label as it appears in the document, e.g. "Name of Applicant". */
  label: z.string(),
  value: z.string(),
  category: z.enum(FACT_CATEGORIES),
  /** Verbatim supporting text from the document. */
  quote: z.string(),
  /** Chunk the quote came from, e.g. "D2-C1". */
  chunkId: z.string().nullable(),
  /** Server-side check: was the quote actually found in the extracted document text? */
  verified: z.boolean(),
  origin: z.literal('extracted'),
});
export type ExtractedFact = z.infer<typeof ExtractedFactSchema>;

export const DocumentAnalysisSchema = z.object({
  documentLabel: DocumentLabelSchema,
  /** Short AI-written description of the document (interpretation). */
  summary: z.string(),
  documentType: z.string(),
  facts: z.array(ExtractedFactSchema),
  /** Information the instruction asks for that this document does not contain. */
  missingInformation: z.array(z.string()),
});
export type DocumentAnalysis = z.infer<typeof DocumentAnalysisSchema>;

/* ------------------------------------------------------------------ */
/* Cross-document output                                              */
/* ------------------------------------------------------------------ */

export const ComparisonCellSchema = z.object({
  documentLabel: DocumentLabelSchema,
  /** null = the document does not state this field. Values are copied from facts, never generated. */
  value: z.string().nullable(),
  factIds: z.array(z.string()),
});
export type ComparisonCell = z.infer<typeof ComparisonCellSchema>;

export const ComparisonRowSchema = z.object({
  field: z.string(),
  label: z.string(),
  cells: z.array(ComparisonCellSchema),
  /** Computed by the server from normalised fact values. */
  status: z.enum(['consistent', 'inconsistent', 'partial', 'single_source']),
  /** Optional AI note on the row (interpretation). */
  note: z.string().nullable(),
});
export type ComparisonRow = z.infer<typeof ComparisonRowSchema>;

export const FindingSchema = z.object({
  id: z.string(),
  type: z.enum(FINDING_TYPES),
  severity: z.enum(SEVERITIES),
  title: z.string(),
  description: z.string(),
  confidence: z.enum(CONFIDENCES),
  /** Documents that support (or are implicated by) this finding. Always ≥ 1. */
  documentLabels: z.array(DocumentLabelSchema).min(1),
  /** Facts the finding relies on. */
  factIds: z.array(z.string()),
  origin: z.literal('ai_interpretation'),
});
export type Finding = z.infer<typeof FindingSchema>;

export const AnalysisResultSchema = z.object({
  analysisId: z.string(),
  prompt: z.string(),
  provider: z.enum(PROVIDERS),
  model: z.string(),
  createdAt: z.string(),
  durationMs: z.number(),
  documents: z.array(DocumentSummarySchema),
  perDocument: z.array(DocumentAnalysisSchema),
  comparison: z.array(ComparisonRowSchema),
  findings: z.array(FindingSchema),
  summary: z.object({
    text: z.string(),
    documentLabels: z.array(DocumentLabelSchema),
    origin: z.literal('ai_interpretation'),
  }),
  /** Pipeline-level warnings (dropped references, truncation, failed documents …). */
  warnings: z.array(z.string()),
});
export type AnalysisResult = z.infer<typeof AnalysisResultSchema>;

/* ------------------------------------------------------------------ */
/* API envelopes                                                      */
/* ------------------------------------------------------------------ */

export interface AnalysisListItem {
  analysisId: string;
  prompt: string;
  provider: ProviderName;
  status: 'completed' | 'failed';
  createdAt: string;
  documentCount: number;
  findingCount: number;
}

export interface ApiError {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export interface ServerConfigInfo {
  provider: ProviderName;
  model: string;
  maxFiles: number;
  maxFileSizeMb: number;
  maxPromptChars: number;
  acceptedExtensions: string[];
  ocrEnabled: boolean;
}

/** Extensions accepted by the server. Client uses it for early feedback only — the server re-validates. */
export const ACCEPTED_EXTENSIONS = ['.pdf', '.txt', '.md', '.csv', '.png', '.jpg', '.jpeg'] as const;
