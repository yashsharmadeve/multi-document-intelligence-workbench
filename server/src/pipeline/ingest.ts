import { createHash } from 'node:crypto';
import type { UploadedFile, IngestedDocument } from './types.js';
import type { ExtractorRegistry } from './extractors/index.js';
import { detectKind, sanitizeFilename } from './fileValidation.js';
import { chunkText } from './chunking.js';
import { DocumentProcessingError } from '../utils/errors.js';

export interface IngestOptions {
  extractors: ExtractorRegistry;
  chunkSizeChars: number;
  maxFileSizeBytes: number;
}

/**
 * Validate, extract and chunk ONE document. Never throws: failures are captured on the document
 * so that one bad file does not break the analysis of the others.
 */
export async function ingestDocument(file: UploadedFile, index: number, opts: IngestOptions): Promise<IngestedDocument> {
  const label = `D${index + 1}`;
  const filename = sanitizeFilename(file.originalName);
  const base: IngestedDocument = {
    label,
    filename,
    mimeType: file.declaredMimeType || 'application/octet-stream',
    kind: null,
    sizeBytes: file.buffer.length,
    sha256: createHash('sha256').update(file.buffer).digest('hex'),
    status: 'failed',
    error: null,
    text: '',
    chunks: [],
    truncated: false,
    warnings: [],
  };

  try {
    if (file.buffer.length > opts.maxFileSizeBytes) {
      throw new DocumentProcessingError('File exceeds the maximum allowed size.', 'TOO_LARGE');
    }
    const { kind, mimeType } = detectKind(filename, file.buffer);
    base.kind = kind;
    base.mimeType = mimeType;

    const { text, warnings } = await opts.extractors[kind].extract(file.buffer);
    if (!text.trim()) throw new DocumentProcessingError('No text could be extracted.', 'EMPTY');

    return {
      ...base,
      status: 'processed',
      text,
      chunks: chunkText(text, label, opts.chunkSizeChars),
      warnings,
    };
  } catch (err) {
    const message =
      err instanceof DocumentProcessingError ? err.message : `Unexpected error while reading file: ${(err as Error).message}`;
    if (!(err instanceof DocumentProcessingError)) console.error(`[ingest] ${label} ${filename}:`, err);
    return { ...base, status: 'failed', error: message };
  }
}

export async function ingestDocuments(files: UploadedFile[], opts: IngestOptions): Promise<IngestedDocument[]> {
  // Sequential on purpose: OCR/PDF parsing is CPU-heavy and files are small; keeps memory predictable.
  const out: IngestedDocument[] = [];
  for (const [i, f] of files.entries()) out.push(await ingestDocument(f, i, opts));
  return out;
}
