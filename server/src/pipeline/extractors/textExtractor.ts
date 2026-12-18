import type { Extractor } from '../types.js';

/** Normalise line endings and strip a BOM / control characters. */
export function normaliseText(raw: string): string {
  return raw
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{4,}/g, '\n\n\n')
    .trim();
}

export const textExtractor: Extractor = {
  kind: 'text',
  async extract(buffer) {
    return { text: normaliseText(buffer.toString('utf8')), warnings: [] };
  },
};
