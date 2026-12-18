import type { AppConfig } from '../config/env.js';
import type { LlmProvider } from './types.js';
import { MockProvider } from './mockProvider.js';

/**
 * Single place where the AI backend is chosen. Only the offline mock is shipped;
 * a real LLM would implement LlmProvider and be returned here.
 */
export function createLlmProvider(_config: AppConfig): LlmProvider {
  return new MockProvider();
}

export type { LlmProvider } from './types.js';
