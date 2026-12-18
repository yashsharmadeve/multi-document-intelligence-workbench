import { extractText, getDocumentProxy } from 'unpdf';
import type { Extractor } from '../types.js';
import { normaliseText } from './textExtractor.js';
import { DocumentProcessingError } from '../../utils/errors.js';

const MAX_PAGES = 200;

export const pdfExtractor: Extractor = {
  kind: 'pdf',
  async extract(buffer) {
    let pages: string[];
    let totalPages: number;
    try {
      // Copy into a fresh Uint8Array: pdf.js may transfer/detach the underlying buffer.
      const pdf = await getDocumentProxy(new Uint8Array(buffer));
      const out = await extractText(pdf, { mergePages: false });
      pages = out.text as string[];
      totalPages = out.totalPages;
    } catch (err) {
      const msg = (err as Error).message ?? String(err);
      const reason = /password/i.test(msg) ? 'PDF is password-protected.' : `PDF could not be read (${msg}).`;
      throw new DocumentProcessingError(reason, 'UNREADABLE');
    }

    const warnings: string[] = [];
    if (totalPages > MAX_PAGES) {
      warnings.push(`PDF has ${totalPages} pages; only the first ${MAX_PAGES} were ingested.`);
      pages = pages.slice(0, MAX_PAGES);
    }

    // Keep page markers so findings can be located ("Page 2").
    const text = pages
      .map((p, i) => `--- Page ${i + 1} ---\n${normaliseText(p)}`)
      .join('\n\n');

    const contentChars = pages.join('').replace(/\s/g, '').length;
    if (contentChars === 0) {
      throw new DocumentProcessingError(
        'PDF has no text layer (probably a scanned image). Upload it as PNG/JPG to use OCR.',
        'EMPTY',
      );
    }
    return { text, warnings };
  },
};
