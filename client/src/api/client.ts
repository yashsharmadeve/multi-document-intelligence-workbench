import type { AnalysisListItem, AnalysisResult, ApiError, ServerConfigInfo } from '@workbench/shared';

export class ApiRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

async function handle<T>(res: Response): Promise<T> {
  if (res.ok) return (res.status === 204 ? undefined : await res.json()) as T;
  let body: ApiError | undefined;
  try {
    body = (await res.json()) as ApiError;
  } catch {
    /* non-JSON error (e.g. proxy) */
  }
  throw new ApiRequestError(
    body?.error.message ?? `Request failed (${res.status})`,
    res.status,
    body?.error.code ?? 'HTTP_ERROR',
    body?.error.details,
  );
}

export const api = {
  config: () => fetch('/api/config').then((r) => handle<ServerConfigInfo>(r)),

  analyse: (prompt: string, files: File[], signal?: AbortSignal) => {
    const form = new FormData();
    form.append('prompt', prompt);
    for (const f of files) form.append('files', f, f.name);
    return fetch('/api/analyses', { method: 'POST', body: form, signal }).then((r) => handle<AnalysisResult>(r));
  },

  list: () => fetch('/api/analyses').then((r) => handle<AnalysisListItem[]>(r)),

  get: (id: string) => fetch(`/api/analyses/${encodeURIComponent(id)}`).then((r) => handle<AnalysisResult>(r)),

  documentText: (id: string, label: string) =>
    fetch(`/api/analyses/${encodeURIComponent(id)}/documents/${encodeURIComponent(label)}/text`).then((r) =>
      handle<{ label: string; filename: string; text: string }>(r),
    ),

  remove: (id: string) => fetch(`/api/analyses/${encodeURIComponent(id)}`, { method: 'DELETE' }).then((r) => handle<void>(r)),
};
