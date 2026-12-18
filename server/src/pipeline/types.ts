import type { DocumentKind, DocumentLabel, DocumentStatus } from '@workbench/shared';

/** A file as received from the HTTP layer (kept in memory, never written to disk). */
export interface UploadedFile {
  originalName: string;
  declaredMimeType: string;
  buffer: Buffer;
}

/** An addressable slice of a document so that every quote can be traced to a location. */
export interface Chunk {
  id: string; // e.g. "D1-C3"
  index: number;
  text: string;
  start: number; // char offset in the full extracted text
  end: number;
}

/** Output of an extractor. */
export interface ExtractionOutput {
  text: string;
  warnings: string[];
}

export interface Extractor {
  readonly kind: DocumentKind;
  extract(buffer: Buffer): Promise<ExtractionOutput>;
}

/** A document after validation + text extraction + chunking. Document boundaries are kept for the whole pipeline. */
export interface IngestedDocument {
  label: DocumentLabel;
  filename: string;
  mimeType: string;
  kind: DocumentKind | null;
  sizeBytes: number;
  sha256: string;
  status: DocumentStatus;
  error: string | null;
  text: string;
  chunks: Chunk[];
  truncated: boolean;
  warnings: string[];
}
