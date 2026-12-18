import type { AppConfig } from '../config/env.js';
import type { LlmProvider } from './types.js';
import { GeminiProvider } from './geminiProvider.js';
import { MockProvider } from './mockProvider.js';

export function createLlmProvider(config: AppConfig): LlmProvider {
  if (config.provider === 'gemini') {
    return new GeminiProvider(config.geminiApiKey, config.geminiModel, config.llmTimeoutMs);
  }
  return new MockProvider();
}

export type { LlmProvider } from './types.js';
