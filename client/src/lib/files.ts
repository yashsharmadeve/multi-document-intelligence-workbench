import { ACCEPTED_EXTENSIONS } from '@workbench/shared';

export interface SelectedFile {
  id: string;
  file: File;
  /** Client-side pre-check only — the server re-validates content. */
  problem: string | null;
}

export function extensionOf(name: string): string {
  const i = name.lastIndexOf('.');
  return i >= 0 ? name.slice(i).toLowerCase() : '';
}

export function precheck(file: File, maxSizeMb: number, accepted: readonly string[] = ACCEPTED_EXTENSIONS): string | null {
  const ext = extensionOf(file.name);
  if (!accepted.includes(ext)) return `Unsupported type ${ext || '(none)'} — will be rejected`;
  if (file.size === 0) return 'Empty file — will be rejected';
  if (file.size > maxSizeMb * 1024 * 1024) return `Larger than ${maxSizeMb} MB`;
  return null;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
