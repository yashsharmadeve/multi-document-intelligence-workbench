import path from 'node:path';
import type { DocumentKind } from '@workbench/shared';
import { DocumentProcessingError } from '../utils/errors.js';

const EXTENSION_KIND: Record<string, DocumentKind> = {
  '.pdf': 'pdf',
  '.txt': 'text',
  '.md': 'text',
  '.csv': 'csv',
  '.png': 'image',
  '.jpg': 'image',
  '.jpeg': 'image',
};

const KIND_MIME: Record<DocumentKind, (ext: string) => string> = {
  pdf: () => 'application/pdf',
  text: (ext) => (ext === '.md' ? 'text/markdown' : 'text/plain'),
  csv: () => 'text/csv',
  image: (ext) => (ext === '.png' ? 'image/png' : 'image/jpeg'),
};

export const SUPPORTED_EXTENSIONS = Object.keys(EXTENSION_KIND);

/**
 * Remove path components and anything that is not a safe filename character.
 * The result is only ever used as a display label / DB value — never as a filesystem path.
 */
export function sanitizeFilename(name: string): string {
  const base = path.basename(name.replace(/\\/g, '/'));
  const cleaned = base
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}._ -]/gu, '_')
    .replace(/\.{2,}/g, '.')
    .replace(/^[.\s]+/, '')
    .trim()
    .slice(0, 150);
  return cleaned || 'unnamed';
}

function startsWith(buf: Buffer, bytes: number[]): boolean {
  return bytes.every((b, i) => buf[i] === b);
}

/** Heuristic: is this buffer plausible UTF-8 text (no NUL bytes, few replacement chars)? */
export function looksLikeText(buf: Buffer): boolean {
  const sample = buf.subarray(0, Math.min(buf.length, 64 * 1024));
  if (sample.includes(0)) return false;
  const decoded = sample.toString('utf8');
  const replacements = (decoded.match(/\uFFFD/g) ?? []).length;
  return replacements <= Math.max(2, decoded.length * 0.01);
}

/**
 * Decide the document kind from the extension AND the actual bytes ("magic numbers").
 * The browser-supplied MIME type is not trusted.
 */
export function detectKind(filename: string, buffer: Buffer): { kind: DocumentKind; mimeType: string } {
  const ext = path.extname(filename).toLowerCase();
  const kind = EXTENSION_KIND[ext];
  if (!kind) {
    throw new DocumentProcessingError(
      `Unsupported file type "${ext || '(none)'}". Supported: ${SUPPORTED_EXTENSIONS.join(', ')}`,
      'UNSUPPORTED_TYPE',
    );
  }
  if (buffer.length === 0) {
    throw new DocumentProcessingError('File is empty.', 'EMPTY');
  }

  const ok = (() => {
    switch (kind) {
      case 'pdf':
        return startsWith(buffer, [0x25, 0x50, 0x44, 0x46, 0x2d]); // %PDF-
      case 'image':
        return ext === '.png'
          ? startsWith(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
          : startsWith(buffer, [0xff, 0xd8, 0xff]);
      case 'text':
      case 'csv':
        return looksLikeText(buffer);
    }
  })();

  if (!ok) {
    throw new DocumentProcessingError(
      `File content does not match its "${ext}" extension (it may be corrupted or renamed).`,
      'CONTENT_MISMATCH',
    );
  }
  return { kind, mimeType: KIND_MIME[kind](ext) };
}
