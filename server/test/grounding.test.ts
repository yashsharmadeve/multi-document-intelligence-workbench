import { describe, expect, it } from 'vitest';
import { buildComparison, groundDocumentExtraction, groundFindings } from '../src/pipeline/grounding.js';
import { chunkText } from '../src/pipeline/chunking.js';
import { normaliseValue, valuesEquivalent } from '../src/pipeline/normalise.js';
import type { IngestedDocument } from '../src/pipeline/types.js';

function doc(label: string, text: string): IngestedDocument {
  return {
    label, filename: `${label}.txt`, mimeType: 'text/plain', kind: 'text', sizeBytes: text.length, sha256: 'x',
    status: 'processed', error: null, text, chunks: chunkText(text, label, 1000), truncated: false, warnings: [],
  };
}

describe('value normalisation', () => {
  it('treats formatting-only differences as equivalent', () => {
    expect(valuesEquivalent('£1,250,000', '1250000')).toBe(true);
    expect(valuesEquivalent('42 Willow St, Riverton', '42 Willow Street, Riverton')).toBe(true);
    expect(valuesEquivalent('14/03/1988', '14 March 1988')).toBe(true);
    expect(valuesEquivalent('Priya Raman', 'Priya Ramen')).toBe(false);
    expect(normaliseValue('FHL-2219-0045')).not.toBe(normaliseValue('FHL-2219-0054'));
  });
});

describe('grounding of LLM output', () => {
  const d1 = doc('D1', 'Applicant name: Priya Raman\nAnnual revenue: £1,250,000');
  const d2 = doc('D2', 'Account name: Priya Ramen');

  const a1 = groundDocumentExtraction(d1, {
    documentType: 'Form', summary: '', missingInformation: [],
    facts: [
      { field: 'full_name', label: 'Applicant name', value: 'Priya Raman', category: 'identity', quote: 'Applicant name: Priya Raman', chunkId: 'D1-C1' },
      // hallucinated quote — must be flagged as unverified
      { field: 'annual_revenue', label: 'Revenue', value: '£2,000,000', category: 'financial', quote: 'Revenue: £2,000,000', chunkId: 'D1-C9' },
    ],
  });
  const a2 = groundDocumentExtraction(d2, {
    documentType: 'Statement', summary: '', missingInformation: [],
    facts: [{ field: 'full_name', label: 'Account name', value: 'Priya Ramen', category: 'identity', quote: 'account name:  priya ramen', chunkId: null }],
  });
  const facts = [...a1.facts, ...a2.facts];

  it('assigns server-side fact ids and verifies quotes against the source text', () => {
    expect(a1.facts.map((f) => f.id)).toEqual(['D1-F1', 'D1-F2']);
    expect(a1.facts[0]).toMatchObject({ verified: true, chunkId: 'D1-C1', origin: 'extracted' });
    expect(a1.facts[1]).toMatchObject({ verified: false });
    // case/whitespace-insensitive match, chunk located even when the model omitted it
    expect(a2.facts[0]).toMatchObject({ verified: true, chunkId: 'D2-C1' });
  });

  it('builds comparison cells from facts (never from model text) and flags inconsistencies', () => {
    const warnings: string[] = [];
    const rows = buildComparison(
      [{ field: 'full_name', label: 'Name', factIds: ['D1-F1', 'D2-F1', 'D9-F9'], note: null }],
      facts, ['D1', 'D2'], warnings,
    );
    expect(rows[0]).toMatchObject({ status: 'inconsistent' });
    expect(rows[0]!.cells).toEqual([
      { documentLabel: 'D1', value: 'Priya Raman', factIds: ['D1-F1'] },
      { documentLabel: 'D2', value: 'Priya Ramen', factIds: ['D2-F1'] },
    ]);
    expect(warnings.join(' ')).toMatch(/unknown facts/);
  });

  it('removes unknown references and drops findings that cannot be traced to a document', () => {
    const warnings: string[] = [];
    const findings = groundFindings(
      [
        { type: 'discrepancy', severity: 'high', title: 'Name mismatch', description: '', confidence: 'high', documentLabels: [], factIds: ['D1-F1', 'D2-F1', 'BOGUS'] },
        { type: 'insight', severity: 'info', title: 'Untraceable', description: '', confidence: 'low', documentLabels: ['D7'], factIds: [] },
      ],
      facts, ['D1', 'D2'], warnings,
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ documentLabels: ['D1', 'D2'], factIds: ['D1-F1', 'D2-F1'], origin: 'ai_interpretation' });
    expect(warnings).toHaveLength(2);
  });
});
