import type { Chunk } from './types.js';

/**
 * Split text into chunks of at most `maxChars`, preferring paragraph, then line, then sentence boundaries.
 * Each chunk gets a stable id (D1-C1, D1-C2 …) used as a provenance location.
 */
export function chunkText(text: string, docLabel: string, maxChars: number): Chunk[] {
  const chunks: Chunk[] = [];
  let pos = 0;
  while (pos < text.length) {
    let end = Math.min(pos + maxChars, text.length);
    if (end < text.length) {
      const window = text.slice(pos, end);
      const minCut = Math.floor(maxChars * 0.5);
      const cut = [window.lastIndexOf('\n\n'), window.lastIndexOf('\n'), window.lastIndexOf('. ')].find(
        (i) => i >= minCut,
      );
      if (cut !== undefined) end = pos + cut + 1;
    }
    const slice = text.slice(pos, end);
    if (slice.trim()) {
      chunks.push({ id: `${docLabel}-C${chunks.length + 1}`, index: chunks.length, text: slice, start: pos, end });
    }
    pos = end;
  }
  return chunks;
}

/**
 * Group consecutive chunks into windows that each fit in one LLM call.
 * Used to analyse large documents in several passes instead of silently cutting them.
 */
export function groupChunksIntoWindows(chunks: Chunk[], maxCharsPerWindow: number): Chunk[][] {
  const windows: Chunk[][] = [];
  let current: Chunk[] = [];
  let size = 0;
  for (const c of chunks) {
    if (current.length > 0 && size + c.text.length > maxCharsPerWindow) {
      windows.push(current);
      current = [];
      size = 0;
    }
    current.push(c);
    size += c.text.length;
  }
  if (current.length) windows.push(current);
  return windows;
}
