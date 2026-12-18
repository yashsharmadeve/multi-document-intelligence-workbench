import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { AnalysisResult } from '@workbench/shared';
import { createApp } from '../src/app.js';
import { openDatabase, type Db } from '../src/db/database.js';
import { MockProvider } from '../src/llm/mockProvider.js';
import { sample, testConfig } from './helpers.js';

/**
 * End-to-end through HTTP: upload → validate → extract → per-document analysis → cross-document
 * synthesis → grounding → persistence, using the deterministic mock LLM and an in-memory DB.
 */
describe('POST /api/analyses (end-to-end with mock LLM)', () => {
  let db: Db;
  let app: ReturnType<typeof createApp>;

  beforeAll(() => {
    db = openDatabase(':memory:');
    app = createApp({ config: testConfig(), db, llm: new MockProvider() });
  });
  afterAll(() => db.close());

  it('analyses mixed formats, isolates the invalid file and traces every finding to its documents', async () => {
    const res = await request(app)
      .post('/api/analyses')
      .field('prompt', 'Highlight discrepancies in names, addresses, licence details or revenue figures.')
      .attach('files', sample('loan-application/01_application_form.txt'), '01_application_form.txt')
      .attach('files', sample('loan-application/02_bank_statement_summary.csv'), '02_bank_statement_summary.csv')
      .attach('files', sample('loan-application/03_food_business_licence.pdf'), '03_food_business_licence.pdf')
      .attach('files', sample('loan-application/04_financial_statements_fy2026.pdf'), '04_financial_statements_fy2026.pdf')
      .attach('files', sample('invalid/renamed_not_really.pdf'), 'renamed_not_really.pdf');

    expect(res.status).toBe(201);
    const result = res.body as AnalysisResult;

    // Document boundaries and statuses are preserved
    expect(result.documents.map((d) => [d.label, d.status])).toEqual([
      ['D1', 'processed'], ['D2', 'processed'], ['D3', 'processed'], ['D4', 'processed'], ['D5', 'failed'],
    ]);
    expect(result.documents[4]!.error).toMatch(/does not match/);
    expect(result.warnings.some((w) => w.includes('D5'))).toBe(true);

    // Each processed document was analysed independently and every fact is grounded
    expect(result.perDocument).toHaveLength(4);
    const allFacts = result.perDocument.flatMap((d) => d.facts);
    for (const f of allFacts) {
      expect(f.id.startsWith(`${f.documentLabel}-F`)).toBe(true);
      expect(f.verified).toBe(true);
    }

    // Planted discrepancies are found and attributed to the right documents
    const nameRow = result.comparison.find((r) => r.field === 'full_name');
    expect(nameRow?.status).toBe('inconsistent');
    const licence = result.findings.find((f) => f.type === 'discrepancy' && f.title.toLowerCase().includes('licence number'));
    expect(licence?.documentLabels).toEqual(['D1', 'D3']);
    const revenue = result.findings.find((f) => f.type === 'discrepancy' && f.title.toLowerCase().includes('annual revenue'));
    expect(revenue?.documentLabels).toEqual(['D1', 'D4']);

    // Formatting-only differences are not discrepancies: "42 Willow Street" (D1) vs "42 Willow St" (D2)
    const address = result.comparison.find((r) => r.field === 'address');
    expect(address?.status).toBe('partial');
    expect(result.findings.some((f) => f.type === 'discrepancy' && f.title.startsWith('Address'))).toBe(false);
    expect(nameRow?.cells.map((c) => c.value)).toEqual(['Priya Raman', 'Priya Ramen', 'Priya Raman', 'Priya Raman']);

    // Every finding is traceable
    for (const f of result.findings) {
      expect(f.documentLabels.length).toBeGreaterThan(0);
      expect(f.origin).toBe('ai_interpretation');
      for (const id of f.factIds) expect(allFacts.some((x) => x.id === id)).toBe(true);
    }

    // Persisted and retrievable
    const again = await request(app).get(`/api/analyses/${result.analysisId}`);
    expect(again.status).toBe(200);
    expect(again.body.findings).toEqual(result.findings);
    const text = await request(app).get(`/api/analyses/${result.analysisId}/documents/D3/text`);
    expect(text.body.text).toContain('FHL-2219-0054');
  });

  it('rejects requests without an instruction or without files', async () => {
    const noPrompt = await request(app).post('/api/analyses').attach('files', sample('contracts/service_agreement.md'), 'a.md');
    expect(noPrompt.status).toBe(400);
    expect(noPrompt.body.error.code).toBe('VALIDATION_ERROR');

    const noFiles = await request(app).post('/api/analyses').field('prompt', 'Compare all documents please');
    expect(noFiles.status).toBe(400);
  });

  it('returns 400 with per-document reasons when no document is readable', async () => {
    const res = await request(app)
      .post('/api/analyses')
      .field('prompt', 'Extract key dates and obligations')
      .attach('files', sample('invalid/unsupported.docx'), 'unsupported.docx')
      .attach('files', Buffer.alloc(0), 'empty.txt');
    expect(res.status).toBe(400);
    expect(res.body.error.details.documents).toHaveLength(2);
  });

  it('returns 404 for unknown analysis ids', async () => {
    expect((await request(app).get('/api/analyses/not-a-uuid')).status).toBe(404);
  });
});
