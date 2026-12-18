import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, type AppConfig } from '../src/config/env.js';

export const SAMPLES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../samples');

export const sample = (rel: string): Buffer => readFileSync(path.join(SAMPLES, rel));

export function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    ...loadConfig({ NODE_ENV: 'test', LLM_PROVIDER: 'mock', DATABASE_PATH: ':memory:', ENABLE_OCR: 'false' }),
    ...overrides,
  };
}
