import type { FactCategory } from '@workbench/shared';
import type {
  DocExtractionInput,
  LlmProvider,
  RawDocExtraction,
  RawSynthesis,
  SynthesisFactInput,
  SynthesisInput,
} from './types.js';
import { canonicalField, categoryForField } from './vocabulary.js';
import { normaliseValue, parseDate } from '../pipeline/normalise.js';

/**
 * Deterministic, offline analyser with the same interface as the real LLM.
 * Used when no API key is configured, and in automated tests.
 * It is intentionally rule-based: "Key: Value" lines, CSV rows, dates and money amounts.
 */
export class MockProvider implements LlmProvider {
  readonly name = 'mock' as const;
  readonly model = 'rule-based-mock-v1';

  async extractDocument(input: DocExtractionInput): Promise<RawDocExtraction> {
    const facts: RawDocExtraction['facts'] = [];
    const seen = new Set<string>();
    const add = (label: string, value: string, quote: string, chunkId: string, field?: string, category?: FactCategory) => {
      const v = value.trim();
      if (!v || v.length > 300) return;
      const f = field ?? canonicalField(label);
      const key = `${f}|${normaliseValue(v)}`;
      if (seen.has(key)) return;
      seen.add(key);
      facts.push({ field: f, label: label.trim(), value: v, category: category ?? categoryForField(f, v), quote: quote.trim(), chunkId });
    };

    for (const chunk of input.chunks) {
      for (const rawLine of chunk.text.split('\n')) {
        const line = rawLine.trim();
        if (!line || line.startsWith('--- Page') || line.startsWith('[Columns:')) continue;

        // CSV row rendered as "Row 3 — Metric: Revenue | FY2024: 1,200,000"
        const row = line.match(/^Row \d+ — (.+)$/);
        if (row?.[1]) {
          const cells = row[1].split(' | ').map((c) => {
            const i = c.indexOf(': ');
            return i > 0 ? [c.slice(0, i), c.slice(i + 2)] as const : null;
          }).filter((c): c is readonly [string, string] => c !== null);
          const [first, ...rest] = cells;
          if (first) {
            for (const [col, val] of rest) {
              const quote = line.length <= 300 ? line : `${col}: ${val}`;
              add(`${first[1]} (${col})`, val, quote, chunk.id);
            }
          }
          continue;
        }

        // "Key: Value" lines
        const kv = line.match(/^([A-Za-z][A-Za-z0-9 /&().'#-]{1,60}?)\s*[:=]\s*(.+)$/);
        if (kv?.[1] && kv[2]) {
          add(kv[1], kv[2], line, chunk.id);
          continue;
        }

        // Free text: dates and money amounts mentioned in prose
        for (const m of line.matchAll(/\b(\d{1,2}(?:st|nd|rd|th)? (?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* \d{4}|\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{4})\b/gi)) {
          if (parseDate(m[1]!)) add('Date mentioned', m[1]!, line.slice(0, 200), chunk.id, 'date_mentioned', 'date');
        }
        for (const m of line.matchAll(/(?:[£$€₹]|\b(?:USD|GBP|EUR|INR)\s?)\d[\d,]*(?:\.\d+)?(?:\s?(?:k|m|million|bn))?/gi)) {
          add('Amount mentioned', m[0], line.slice(0, 200), chunk.id, 'amount_mentioned', 'financial');
        }
      }
    }

    return {
      documentType: guessDocumentType(input.filename, facts.map((f) => f.field)),
      summary: `${input.filename} (${input.kind.toUpperCase()}): ${facts.length} data points extracted across ${
        new Set(facts.map((f) => f.category)).size
      } categories.`,
      facts,
      missingInformation: missingFromInstruction(input.instruction, facts.map((f) => f.category)),
    };
  }

  async synthesize(input: SynthesisInput): Promise<RawSynthesis> {
    const processed = input.documents.filter((d) => d.status === 'processed').map((d) => d.label);
    const byField = new Map<string, SynthesisFactInput[]>();
    for (const f of input.facts) {
      if (f.field === 'date_mentioned' || f.field === 'amount_mentioned') continue;
      byField.set(f.field, [...(byField.get(f.field) ?? []), f]);
    }

    const comparisonRows: RawSynthesis['comparisonRows'] = [];
    const findings: RawSynthesis['findings'] = [];

    for (const [field, facts] of byField) {
      const docs = [...new Set(facts.map((f) => f.documentLabel))];
      if (docs.length < 2) continue;
      const label = facts[0]!.label;
      comparisonRows.push({ field, label, factIds: facts.map((f) => f.id), note: null });

      // One representative value per document
      const perDoc = docs.map((d) => facts.find((f) => f.documentLabel === d)!);
      const distinct = new Map<string, SynthesisFactInput[]>();
      for (const f of perDoc) distinct.set(normaliseValue(f.value), [...(distinct.get(normaliseValue(f.value)) ?? []), f]);
      if (distinct.size > 1) {
        const category = facts[0]!.category;
        const severity = ['identity', 'financial', 'licence', 'address'].includes(category) ? 'high' : 'medium';
        findings.push({
          type: 'discrepancy',
          severity,
          title: discrepancyTitle(field, [...distinct.values()].map((g) => g.map((f) => f.documentLabel))),
          description: perDoc.map((f) => `${f.documentLabel}: "${f.value}"`).join('; ') + '.',
          confidence: 'high',
          documentLabels: docs,
          factIds: perDoc.map((f) => f.id),
        });
      }

      const absent = processed.filter((d) => !docs.includes(d));
      if (absent.length && docs.length >= 2 && ['identity', 'address', 'licence', 'financial'].includes(facts[0]!.category)) {
        findings.push({
          type: 'missing_information',
          severity: 'low',
          title: `${humanise(field)} not stated in ${absent.join(', ')}`,
          description: `Present in ${docs.join(', ')} but not found in ${absent.join(', ')}.`,
          confidence: 'medium',
          documentLabels: [...docs, ...absent],
          factIds: perDoc.map((f) => f.id),
        });
      }
    }

    for (const d of input.documents) {
      for (const m of d.missingInformation) {
        findings.push({
          type: 'missing_information',
          severity: 'info',
          title: `${d.label}: ${m}`,
          description: `${d.filename} does not appear to contain this information.`,
          confidence: 'low',
          documentLabels: [d.label],
          factIds: [],
        });
      }
    }

    const discrepancies = findings.filter((f) => f.type === 'discrepancy');
    const failed = input.documents.filter((d) => d.status === 'failed');
    const summary = [
      `Rule-based (mock) analysis of ${processed.length} readable document(s)${failed.length ? `; ${failed.length} could not be read (${failed.map((d) => d.label).join(', ')})` : ''}.`,
      `${comparisonRows.length} attribute(s) appear in more than one document; ${discrepancies.length} of them disagree.`,
      discrepancies.length
        ? `Main discrepancies: ${discrepancies.slice(0, 5).map((d) => d.title).join('; ')}.`
        : 'No conflicting values were detected between documents.',
      'Produced by the deterministic mock analyser (rule-based extraction and comparison).',
    ].join(' ');

    return { summary, summaryDocumentLabels: processed, comparisonRows, findings };
  }
}

/** "Full name in D2 differs from D1, D3" when there is a clear majority value, else a neutral title. */
function discrepancyTitle(field: string, groups: string[][]): string {
  const sorted = [...groups].sort((a, b) => b.length - a.length);
  const [major, ...rest] = sorted;
  if (major && major.length > 1 && major.length > (rest[0]?.length ?? 0)) {
    return `${humanise(field)} in ${rest.flat().join(', ')} differs from ${major.join(', ')}`;
  }
  return `${humanise(field)} differs between ${groups.flat().sort().join(', ')}`;
}

function humanise(field: string): string {
  const s = field.replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function guessDocumentType(filename: string, fields: string[]): string {
  const f = filename.toLowerCase();
  if (/applica/.test(f)) return 'Application form';
  if (/statement|bank/.test(f)) return 'Bank statement';
  if (/licen[cs]e/.test(f)) return 'Licence';
  if (/financ|account|balance|p&l|income/.test(f)) return 'Financial statement';
  if (/contract|agreement/.test(f)) return 'Contract';
  if (/invoice/.test(f)) return 'Invoice';
  if (fields.includes('licence_number')) return 'Licence';
  return 'Document';
}

function missingFromInstruction(instruction: string, categories: string[]): string[] {
  const i = instruction.toLowerCase();
  const out: string[] = [];
  const check = (re: RegExp, cat: string, msg: string) => {
    if (re.test(i) && !categories.includes(cat)) out.push(msg);
  };
  check(/date/, 'date', 'No dates found');
  check(/financ|revenue|amount|value|money/, 'financial', 'No financial values found');
  check(/address/, 'address', 'No address found');
  check(/licen[cs]e/, 'licence', 'No licence details found');
  check(/obligation/, 'obligation', 'No obligations found');
  return out;
}
