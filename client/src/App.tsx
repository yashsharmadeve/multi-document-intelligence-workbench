import { useCallback, useEffect, useRef, useState } from 'react';
import type { AnalysisListItem, AnalysisResult, ServerConfigInfo } from '@workbench/shared';
import { api, ApiRequestError } from './api/client';
import type { SelectedFile } from './lib/files';
import { UploadPanel } from './components/UploadPanel';
import { PromptPanel } from './components/PromptPanel';
import { ResultsView } from './components/ResultsView';
import { HistoryList } from './components/HistoryList';

interface ErrorState {
  message: string;
  documents?: { label: string; filename: string; error: string | null }[];
}

export function App() {
  const [config, setConfig] = useState<ServerConfigInfo | null>(null);
  const [files, setFiles] = useState<SelectedFile[]>([]);
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ErrorState | null>(null);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [history, setHistory] = useState<AnalysisListItem[]>([]);
  const abort = useRef<AbortController | null>(null);

  const refreshHistory = useCallback(() => api.list().then(setHistory).catch(() => undefined), []);

  useEffect(() => {
    api.config().then(setConfig).catch(() => setError({ message: 'Cannot reach the server. Is it running on port 4000?' }));
    refreshHistory();
  }, [refreshHistory]);

  const maxChars = config?.maxPromptChars ?? 2000;
  const sendable = files.filter((f) => !f.problem || !f.problem.startsWith('Larger'));
  const canRun = !busy && sendable.length > 0 && prompt.trim().length >= 5 && prompt.length <= maxChars;

  const run = async () => {
    setBusy(true);
    setError(null);
    abort.current = new AbortController();
    try {
      // Files flagged by the pre-check (except oversize) are still sent so the server can report on them.
      const res = await api.analyse(prompt.trim(), sendable.map((f) => f.file), abort.current.signal);
      setResult(res);
      refreshHistory();
    } catch (e) {
      if ((e as Error).name === 'AbortError') setError({ message: 'Analysis cancelled.' });
      else if (e instanceof ApiRequestError) {
        const docs = (e.details as { documents?: ErrorState['documents'] } | undefined)?.documents;
        setError({ message: e.message, documents: docs });
        refreshHistory();
      } else setError({ message: 'Network error — could not reach the server.' });
    } finally {
      setBusy(false);
      abort.current = null;
    }
  };

  const openPast = async (id: string) => {
    setError(null);
    try {
      setResult(await api.get(id));
    } catch (e) {
      setError({ message: (e as Error).message });
    }
  };

  const deletePast = async (id: string) => {
    await api.remove(id).catch(() => undefined);
    if (result?.analysisId === id) setResult(null);
    refreshHistory();
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="logo">▤</span>
          <div>
            <h1>Multi-Document Intelligence Workbench</h1>
            <div className="muted small">Upload documents · describe the analysis · get traceable findings</div>
          </div>
        </div>
        {config && (
          <span className={`provider ${config.provider}`} title={config.provider === 'mock' ? 'No GEMINI_API_KEY configured — rule-based analyser' : ''}>
            {config.provider === 'gemini' ? `Gemini · ${config.model}` : 'Mock analyser (offline)'}
          </span>
        )}
      </header>

      <main className="layout">
        <div className="main-col">
          <div className="inputs">
            <UploadPanel files={files} onChange={setFiles} config={config} disabled={busy} />
            <PromptPanel value={prompt} onChange={setPrompt} maxChars={maxChars} disabled={busy} />
          </div>

          <div className="actions">
            <button className="btn btn-primary" disabled={!canRun} onClick={run}>
              {busy ? <><span className="spinner" /> Analysing {sendable.length} document(s)…</> : 'Analyse documents'}
            </button>
            {busy && <button className="btn btn-ghost" onClick={() => abort.current?.abort()}>Cancel</button>}
            {!busy && files.length === 0 && <span className="muted small">Add at least one document to start.</span>}
          </div>

          {error && (
            <div className="alert alert-error" role="alert">
              <strong>{error.message}</strong>
              {error.documents && (
                <ul>
                  {error.documents.map((d) => (
                    <li key={d.label}>{d.label} {d.filename}: {d.error}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {result ? <ResultsView key={result.analysisId} result={result} /> : !busy && (
            <div className="panel placeholder">
              <h3>How it works</h3>
              <ol>
                <li>Each document is validated, its text extracted (PDF parser, CSV parser or OCR) and split into referenced sections.</li>
                <li>Every document is analysed <em>independently</em>: facts are extracted with a verbatim quote, then checked against the source.</li>
                <li>The extracted facts — never one merged blob of text — are compared <em>collectively</em> to produce findings.</li>
                <li>Every finding cites its documents (D1, D2…) and facts, which you can click to see the source text.</li>
              </ol>
              <p className="muted small">Try the synthetic files in <code>samples/loan-application</code>.</p>
            </div>
          )}
        </div>
        <HistoryList items={history} activeId={result?.analysisId ?? null} onOpen={openPast} onDelete={deletePast} />
      </main>
    </div>
  );
}
