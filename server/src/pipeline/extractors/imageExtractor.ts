import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import type { Extractor } from '../types.js';
import { normaliseText } from './textExtractor.js';
import { DocumentProcessingError } from '../../utils/errors.js';

const OCR_TIMEOUT_MS = 60_000;

/** English language data is bundled via @tesseract.js-data/eng so OCR works offline (no CDN download). */
function localLangPath(): string | undefined {
  try {
    const require = createRequire(import.meta.url);
    return path.join(path.dirname(require.resolve('@tesseract.js-data/eng/package.json')), '4.0.0_best_int');
  } catch {
    return undefined;
  }
}

/** OCR via tesseract.js (pure WASM; downloads English language data on first use). */
export function createImageExtractor(enabled: boolean): Extractor {
  return {
    kind: 'image',
    async extract(buffer) {
      if (!enabled) {
        throw new DocumentProcessingError('Image OCR is disabled on this server (ENABLE_OCR=false).', 'UNSUPPORTED_TYPE');
      }
      // Lazy import so the (large) OCR engine is only loaded when an image is uploaded.
      const { createWorker } = await import('tesseract.js');
      const langPath = localLangPath();
      let workerError: unknown;
      const worker = await createWorker('eng', 1, {
        ...(langPath ? { langPath, gzip: true } : {}),
        cachePath: path.join(os.tmpdir(), 'workbench-tessdata'),
        // Without an errorHandler tesseract.js throws inside a worker callback, which would crash the server.
        errorHandler: (e: unknown) => {
          workerError = e;
        },
      }).catch((e: unknown) => {
        throw new DocumentProcessingError(`OCR engine could not start: ${String((e as Error)?.message ?? workerError ?? e)}`, 'UNREADABLE');
      });
      let timer: NodeJS.Timeout | undefined;
      try {
        const result = await Promise.race([
          worker.recognize(buffer),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error('OCR timed out')), OCR_TIMEOUT_MS);
          }),
        ]);
        const text = normaliseText(result.data.text ?? '');
        const warnings: string[] = [];
        const confidence = result.data.confidence ?? 0;
        if (!text) throw new DocumentProcessingError('No readable text found in image.', 'EMPTY');
        if (confidence < 60) {
          warnings.push(`Low OCR confidence (${Math.round(confidence)}%). Values from this image may be misread.`);
        }
        return { text, warnings };
      } catch (err) {
        if (err instanceof DocumentProcessingError) throw err;
        throw new DocumentProcessingError(`Image could not be processed: ${(err as Error).message}`, 'UNREADABLE');
      } finally {
        if (timer) clearTimeout(timer);
        await worker.terminate().catch(() => undefined);
      }
    },
  };
}
