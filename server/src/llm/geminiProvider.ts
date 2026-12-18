import { GoogleGenAI, Type, type Schema } from '@google/genai';
import type { ZodType } from 'zod';
import { CONFIDENCES, FACT_CATEGORIES, FINDING_TYPES, SEVERITIES } from '@workbench/shared';
import {
  RawDocExtractionSchema,
  RawSynthesisSchema,
  type DocExtractionInput,
  type LlmProvider,
  type RawDocExtraction,
  type RawSynthesis,
  type SynthesisInput,
} from './types.js';
import {
  EXTRACTION_SYSTEM_PROMPT,
  SYNTHESIS_SYSTEM_PROMPT,
  buildExtractionUserPrompt,
  buildSynthesisUserPrompt,
} from './prompts.js';
import { LlmError } from '../utils/errors.js';

/* ---------- Gemini structured-output schemas (mirror the zod schemas) ---------- */

const str = (description?: string): Schema => ({ type: Type.STRING, ...(description ? { description } : {}) });
const strArr = (description?: string): Schema => ({ type: Type.ARRAY, items: { type: Type.STRING }, ...(description ? { description } : {}) });

const EXTRACTION_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    documentType: str('e.g. "Loan application form", "Bank statement", "Driving licence"'),
    summary: str(),
    facts: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          field: str('snake_case key'),
          label: str('label as written in the document'),
          value: str(),
          category: { type: Type.STRING, enum: [...FACT_CATEGORIES] },
          quote: str('verbatim excerpt from the document'),
          chunkId: str('id of the chunk containing the quote'),
        },
        required: ['field', 'label', 'value', 'category', 'quote', 'chunkId'],
        propertyOrdering: ['field', 'label', 'value', 'category', 'quote', 'chunkId'],
      },
    },
    missingInformation: strArr(),
  },
  required: ['documentType', 'summary', 'facts', 'missingInformation'],
  propertyOrdering: ['documentType', 'summary', 'facts', 'missingInformation'],
};

const SYNTHESIS_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    summary: str(),
    summaryDocumentLabels: strArr(),
    comparisonRows: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          field: str(),
          label: str(),
          factIds: strArr(),
          note: str('optional short note; empty string if none'),
        },
        required: ['field', 'label', 'factIds'],
        propertyOrdering: ['field', 'label', 'factIds', 'note'],
      },
    },
    findings: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          type: { type: Type.STRING, enum: [...FINDING_TYPES] },
          severity: { type: Type.STRING, enum: [...SEVERITIES] },
          title: str(),
          description: str(),
          confidence: { type: Type.STRING, enum: [...CONFIDENCES] },
          documentLabels: strArr(),
          factIds: strArr(),
        },
        required: ['type', 'severity', 'title', 'description', 'confidence', 'documentLabels', 'factIds'],
        propertyOrdering: ['type', 'severity', 'title', 'description', 'confidence', 'documentLabels', 'factIds'],
      },
    },
  },
  required: ['summary', 'summaryDocumentLabels', 'comparisonRows', 'findings'],
  propertyOrdering: ['summary', 'summaryDocumentLabels', 'comparisonRows', 'findings'],
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function isRetryable(err: unknown): boolean {
  const msg = String((err as { message?: string })?.message ?? err);
  const status = (err as { status?: number })?.status;
  return status === 429 || status === 500 || status === 503 || /\b(429|500|503|UNAVAILABLE|RESOURCE_EXHAUSTED|overloaded)\b/i.test(msg);
}

export class GeminiProvider implements LlmProvider {
  readonly name = 'gemini' as const;
  private readonly client: GoogleGenAI;

  constructor(
    apiKey: string,
    readonly model: string,
    private readonly timeoutMs: number,
  ) {
    this.client = new GoogleGenAI({ apiKey });
  }

  extractDocument(input: DocExtractionInput): Promise<RawDocExtraction> {
    return this.generateJson(
      EXTRACTION_SYSTEM_PROMPT,
      buildExtractionUserPrompt(input),
      EXTRACTION_RESPONSE_SCHEMA,
      RawDocExtractionSchema,
      `extract ${input.documentLabel}`,
    );
  }

  synthesize(input: SynthesisInput): Promise<RawSynthesis> {
    return this.generateJson(
      SYNTHESIS_SYSTEM_PROMPT,
      buildSynthesisUserPrompt(input),
      SYNTHESIS_RESPONSE_SCHEMA,
      RawSynthesisSchema,
      'synthesis',
    );
  }

  /**
   * Call Gemini with JSON mode + response schema, then validate with zod.
   * Retries transient API errors with backoff, and retries once with the validation error
   * fed back to the model if the JSON does not match the schema.
   */
  private async generateJson<T>(
    system: string,
    user: string,
    responseSchema: Schema,
    zodSchema: ZodType<T, any, any>,
    tag: string,
  ): Promise<T> {
    let prompt = user;
    let lastError: unknown;
    for (let attempt = 1; attempt <= 3; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const res = await this.client.models.generateContent({
          model: this.model,
          contents: prompt,
          config: {
            systemInstruction: system,
            responseMimeType: 'application/json',
            responseSchema,
            temperature: 0.1,
            abortSignal: controller.signal,
          },
        });
        const text = res.text ?? '';
        let json: unknown;
        try {
          json = JSON.parse(text);
        } catch {
          throw new SchemaMismatch(`Response was not valid JSON (${text.slice(0, 120)}…)`);
        }
        const parsed = zodSchema.safeParse(json);
        if (!parsed.success) {
          throw new SchemaMismatch(parsed.error.issues.slice(0, 5).map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
        }
        return parsed.data;
      } catch (err) {
        lastError = err;
        if (err instanceof SchemaMismatch && attempt < 3) {
          console.warn(`[gemini] ${tag}: schema mismatch, retrying — ${err.message}`);
          prompt = `${user}\n\nYour previous response was invalid: ${err.message}. Return JSON that matches the schema exactly.`;
          continue;
        }
        if (controller.signal.aborted) {
          lastError = new Error(`timed out after ${this.timeoutMs} ms`);
        } else if (isRetryable(err) && attempt < 3) {
          console.warn(`[gemini] ${tag}: transient error, retrying (${attempt})`);
          await sleep(1000 * 2 ** attempt);
          continue;
        }
        break;
      } finally {
        clearTimeout(timer);
      }
    }
    const message = (lastError as Error)?.message ?? String(lastError);
    // Never echo the API key or full provider payloads back to the client.
    throw new LlmError(`Gemini request failed during ${tag}: ${message.replace(/key=[^&\s]+/gi, 'key=***').slice(0, 300)}`);
  }
}

class SchemaMismatch extends Error {}
