import { describe, expect, it } from 'vitest';
import { createImageExtractor } from '../src/pipeline/extractors/imageExtractor.js';
import { sample } from './helpers.js';

describe('image OCR extractor', () => {
  it('reads text from a synthetic ID card scan using bundled language data (offline)', async () => {
    const out = await createImageExtractor(true).extract(sample('loan-application/05_identity_card_scan.png'));
    expect(out.text).toContain('Priya Raman');
    expect(out.text).toContain('RV4 7QP');
  }, 90_000);

  it('reports a clear error when OCR is disabled', async () => {
    await expect(createImageExtractor(false).extract(Buffer.from('x'))).rejects.toThrow(/disabled/);
  });
});
