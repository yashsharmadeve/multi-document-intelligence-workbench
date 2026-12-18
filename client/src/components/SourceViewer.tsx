import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api/client';
import { docColor, useResult, type SourceTarget } from './common';

/** Shows a document's extracted text with the cited quote highlighted — the end of every provenance trail. */
export function SourceViewer({ target, onClose }: { target: SourceTarget; onClose: () => void }) {
  const { result } = useResult();
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const markRef = useRef<HTMLElement>(null);
  const doc = result.documents.find((d) => d.label === target.label);

  useEffect(() => {
    let live = true;
    setText(null);
    setError(null);
    api
      .documentText(result.analysisId, target.label)
      .then((d) => live && setText(d.text))
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [result.analysisId, target.label]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const parts = useMemo(() => {
    if (!text) return null;
    if (!target.quote) return { before: text, match: '', after: '' };
    // Case/whitespace-tolerant search for the quote
    const pattern = target.quote
      .trim()
      .split(/\s+/)
      .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('\\s+');
    const m = new RegExp(pattern, 'i').exec(text);
    if (!m) return { before: text, match: '', after: '', notFound: true };
    return { before: text.slice(0, m.index), match: m[0], after: text.slice(m.index + m[0].length) };
  }, [text, target.quote]);

  useEffect(() => {
    markRef.current?.scrollIntoView({ block: 'center' });
  }, [parts]);

  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <div className="modal" role="dialog" aria-modal="true" aria-label="Document source" onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          <div>
            <span className="doc-badge static" style={{ ['--c' as string]: docColor(target.label) }}>{target.label}</span>{' '}
            <strong>{doc?.filename}</strong>
            <div className="muted small">Extracted text{doc?.kind === 'image' ? ' (OCR)' : ''} · {doc?.charCount.toLocaleString()} characters</div>
          </div>
          <button className="btn btn-ghost" onClick={onClose} aria-label="Close">✕</button>
        </header>
        {target.quote && (
          <div className={`quote-bar ${parts && 'notFound' in parts ? 'warn' : ''}`}>
            Cited text: “{target.quote}”{parts && 'notFound' in parts ? ' — not found verbatim in the extracted text' : ''}
          </div>
        )}
        <div className="modal-body">
          {error && <div className="alert alert-error">{error}</div>}
          {!text && !error && <div className="muted">Loading…</div>}
          {parts && (
            <pre className="source-text">
              {parts.before}
              {parts.match && <mark ref={markRef}>{parts.match}</mark>}
              {parts.after}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}
