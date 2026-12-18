import { z } from 'zod';
import type { ProviderName } from '@workbench/shared';

const boolish = z
  .string()
  .optional()
  .transform((v) => (v === undefined ? undefined : ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())));

const EnvSchema = z.object({
  NODE_ENV: z.string().default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  CORS_ORIGINS: z.string().default('http://localhost:5173'),
  LLM_PROVIDER: z.enum(['gemini', 'mock']).default('gemini'),
  GEMINI_API_KEY: z.string().optional().default(''),
  GEMINI_MODEL: z.string().default('gemini-2.5-flash'),
  LLM_TIMEOUT_MS: z.coerce.number().int().positive().default(90_000),
  DATABASE_PATH: z.string().default('./data/workbench.sqlite'),
  MAX_FILES: z.coerce.number().int().min(1).max(50).default(10),
  MAX_FILE_SIZE_MB: z.coerce.number().positive().max(100).default(10),
  MAX_PROMPT_CHARS: z.coerce.number().int().min(20).max(20_000).default(2000),
  MAX_CHARS_PER_DOCUMENT: z.coerce.number().int().min(1000).default(60_000),
  CHUNK_SIZE_CHARS: z.coerce.number().int().min(500).default(4000),
  ENABLE_OCR: boolish.default('true'),
});

export interface AppConfig {
  nodeEnv: string;
  port: number;
  corsOrigins: string[];
  provider: ProviderName;
  geminiApiKey: string;
  geminiModel: string;
  llmTimeoutMs: number;
  databasePath: string;
  maxFiles: number;
  maxFileSizeBytes: number;
  maxFileSizeMb: number;
  maxPromptChars: number;
  maxCharsPerDocument: number;
  chunkSizeChars: number;
  ocrEnabled: boolean;
}

/** Parse and validate environment variables once; fail fast on bad config. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment configuration — ${issues}`);
  }
  const e = parsed.data;

  let provider: ProviderName = e.LLM_PROVIDER;
  if (provider === 'gemini' && !e.GEMINI_API_KEY.trim()) {
    console.warn('[config] LLM_PROVIDER=gemini but GEMINI_API_KEY is empty — falling back to the mock analyser.');
    provider = 'mock';
  }

  return {
    nodeEnv: e.NODE_ENV,
    port: e.PORT,
    corsOrigins: e.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean),
    provider,
    geminiApiKey: e.GEMINI_API_KEY.trim(),
    geminiModel: e.GEMINI_MODEL,
    llmTimeoutMs: e.LLM_TIMEOUT_MS,
    databasePath: e.DATABASE_PATH,
    maxFiles: e.MAX_FILES,
    maxFileSizeMb: e.MAX_FILE_SIZE_MB,
    maxFileSizeBytes: Math.floor(e.MAX_FILE_SIZE_MB * 1024 * 1024),
    maxPromptChars: e.MAX_PROMPT_CHARS,
    maxCharsPerDocument: e.MAX_CHARS_PER_DOCUMENT,
    chunkSizeChars: e.CHUNK_SIZE_CHARS,
    ocrEnabled: e.ENABLE_OCR ?? true,
  };
}
