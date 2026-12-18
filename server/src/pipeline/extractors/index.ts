import type { DocumentKind } from '@workbench/shared';
import type { Extractor } from '../types.js';
import { textExtractor } from './textExtractor.js';
import { csvExtractor } from './csvExtractor.js';
import { pdfExtractor } from './pdfExtractor.js';
import { createImageExtractor } from './imageExtractor.js';

export type ExtractorRegistry = Record<DocumentKind, Extractor>;

/** Adding a format = write an Extractor and register it here (plus its extension in fileValidation). */
export function createExtractorRegistry(opts: { ocrEnabled: boolean }): ExtractorRegistry {
  return {
    text: textExtractor,
    csv: csvExtractor,
    pdf: pdfExtractor,
    image: createImageExtractor(opts.ocrEnabled),
  };
}
