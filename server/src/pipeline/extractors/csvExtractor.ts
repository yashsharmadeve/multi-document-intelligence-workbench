import { parse } from 'csv-parse/sync';
import type { Extractor } from '../types.js';
import { normaliseText } from './textExtractor.js';
import { DocumentProcessingError } from '../../utils/errors.js';

const MAX_ROWS = 5000;

/**
 * Render CSV into line-oriented text that keeps the table structure readable for the LLM
 * and makes every cell quotable:
 *   - two-column "field,value" files  →  "Field: Value"
 *   - wider tables                    →  "Row 3 — Metric: Revenue | FY2024: 1,200,000 | FY2025: 1,350,000"
 */
export const csvExtractor: Extractor = {
  kind: 'csv',
  async extract(buffer) {
    let rows: string[][];
    try {
      rows = parse(normaliseText(buffer.toString('utf8')), {
        skip_empty_lines: true,
        relax_column_count: true,
        trim: true,
        bom: true,
      }) as string[][];
    } catch (err) {
      throw new DocumentProcessingError(`CSV could not be parsed: ${(err as Error).message}`, 'UNREADABLE');
    }
    if (rows.length === 0) throw new DocumentProcessingError('CSV has no rows.', 'EMPTY');

    const warnings: string[] = [];
    if (rows.length > MAX_ROWS) {
      warnings.push(`CSV has ${rows.length} rows; only the first ${MAX_ROWS} were ingested.`);
      rows = rows.slice(0, MAX_ROWS);
    }

    const [header, ...body] = rows as [string[], ...string[][]];
    const isKeyValue = header.length === 2 && body.every((r) => r.length <= 2);

    const lines: string[] = [];
    if (isKeyValue) {
      lines.push(`[Columns: ${header.join(', ')}]`);
      for (const [k, v] of body) if (k) lines.push(`${k}: ${v ?? ''}`);
    } else {
      lines.push(`[Columns: ${header.join(' | ')}]`);
      body.forEach((row, i) => {
        const cells = row.map((cell, c) => `${header[c] || `Column ${c + 1}`}: ${cell}`).join(' | ');
        lines.push(`Row ${i + 1} — ${cells}`);
      });
    }
    return { text: lines.join('\n'), warnings };
  },
};
