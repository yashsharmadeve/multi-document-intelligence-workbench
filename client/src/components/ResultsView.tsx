import { useCallback, useMemo, useState } from 'react';
import type { AnalysisResult, Finding, FindingType } from '@workbench/shared';
import { CopyButton, DocBadge, EmptyState, FactChip, OriginTag, ResultProvider, docColor, type SourceTarget } from './common';
import { SourceViewer } from './SourceViewer';
import { findingsToMarkdown, resultToMarkdown } from '../lib/markdown';
import { formatBytes } from '../lib/files';

type Tab = 'findings' | 'comparison' | 'facts' | 'documents';

export function ResultsView({ result }: { result: AnalysisResult }) {
  const [tab, setTab] = useState<Tab>('findings');
  const [source, setSource] = useState<SourceTarget | null>(null);
  const factsById = useMemo(() => new Map(result.perDocument.flatMap((d) => d.facts).map((f) => [f.id, f])), [result]);
  const openSource = useCallback((t: SourceTarget) => setSource(t), []);
  const closeSource = useCallback(() => setSource(null), []);

  const failed = result.documents.filter((d) => d.status === 'failed').length;
  const discrepancies = result.findings.filter((f) => f.type === 'discrepancy').length;
  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: 'findings', label: 'Findings', count: result.findings.length },
    { id: 'comparison', label: 'Comparison table', count: result.comparison.length },
    { id: 'facts', label: 'Extracted facts', count: factsById.size },
    { id: 'documents', label: 'Documents', count: result.documents.length },
  ];

  return (
    <ResultProvider value={{ result, factsById, openSource }}>
      <section className="panel results">
        <div className="results-head">
          <div>
            <h2>Results</h2>
            <div className="muted small">
              “{result.prompt}” · {result.provider === 'mock' ? 'Mock analyser' : `Gemini (${result.model})`} ·{' '}
              {(result.durationMs / 1000).toFixed(1)}s
            </div>
          </div>
          <div className="row gap">
            <CopyButton label="Copy as Markdown" getText={() => resultToMarkdown(result)} />
            <CopyButton label="Copy JSON" getText={() => JSON.stringify(result, null, 2)} />
          </div>
        </div>

        <div className="stats">
          <Stat n={result.documents.length - failed} label="documents analysed" />
          <Stat n={discrepancies} label="discrepancies" tone={discrepancies ? 'danger' : undefined} />
          <Stat n={result.findings.filter((f) => f.type === 'missing_information').length} label="missing items" />
          <Stat n={factsById.size} label="facts extracted" />
          {failed > 0 && <Stat n={failed} label="unreadable files" tone="warn" />}
        </div>

        {result.warnings.length > 0 && (
          <details className="alert alert-warn">
            <summary>{result.warnings.length} warning(s)</summary>
            <ul>{result.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
          </details>
        )}

        <div className="summary-card">
          <div className="row between">
            <h3>Consolidated summary</h3>
            <div className="row gap">
              <OriginTag origin="ai_interpretation" />
              <CopyButton getText={() => result.summary.text} />
            </div>
          </div>
          <p className="summary-text">{result.summary.text}</p>
          <div className="sources">Sources: {result.summary.documentLabels.map((l) => <DocBadge key={l} label={l} />)}</div>
        </div>

        <div className="legend small muted">
          <OriginTag origin="extracted" /> values copied from a document and checked against its text ·{' '}
          <OriginTag origin="ai_interpretation" /> conclusions drawn by the AI from those facts. Click any{' '}
          <span className="doc-badge static" style={{ ['--c' as string]: docColor('D1') }}>D1</span> or fact id to see the source.
        </div>

        <nav className="tabs" role="tablist">
          {tabs.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} className={`tab ${tab === t.id ? 'active' : ''}`} onClick={() => setTab(t.id)}>
              {t.label}
              {t.count !== undefined && <span className="count">{t.count}</span>}
            </button>
          ))}
        </nav>

        {tab === 'findings' && <FindingsTab findings={result.findings} />}
        {tab === 'comparison' && <ComparisonTab result={result} />}
        {tab === 'facts' && <FactsTab result={result} />}
        {tab === 'documents' && <DocumentsTab result={result} />}
      </section>
      {source && <SourceViewer target={source} onClose={closeSource} />}
    </ResultProvider>
  );
}

function Stat({ n, label, tone }: { n: number; label: string; tone?: 'danger' | 'warn' }) {
  return (
    <div className={`stat ${tone ?? ''}`}>
      <div className="stat-n">{n}</div>
      <div className="stat-l">{label}</div>
    </div>
  );
}

const GROUPS: { title: string; types: FindingType[] }[] = [
  { title: 'Discrepancies', types: ['discrepancy'] },
  { title: 'Risks', types: ['risk'] },
  { title: 'Missing information', types: ['missing_information'] },
  { title: 'Insights', types: ['insight'] },
];

function FindingsTab({ findings }: { findings: Finding[] }) {
  if (!findings.length) return <EmptyState>No findings were produced for this instruction.</EmptyState>;
  return (
    <div className="stack">
      {GROUPS.map(({ title, types }) => {
        const fs = findings.filter((f) => types.includes(f.type));
        if (!fs.length) return null;
        return (
          <div key={title}>
            <div className="row between section-head">
              <h3>
                {title} <span className="count">{fs.length}</span>
              </h3>
              <CopyButton getText={() => findingsToMarkdown(fs)} />
            </div>
            <ul className="findings">
              {fs.map((f) => (
                <li key={f.id} className={`finding sev-${f.severity}`}>
                  <div className="row between">
                    <strong>{f.title}</strong>
                    <span className={`sev sev-${f.severity}`}>{f.severity}</span>
                  </div>
                  {f.description && <p>{f.description}</p>}
                  <div className="finding-meta">
                    <span>Documents: {f.documentLabels.map((l) => <DocBadge key={l} label={l} />)}</span>
                    {f.factIds.length > 0 && <span>Evidence: {f.factIds.map((id) => <FactChip key={id} id={id} />)}</span>}
                    <span className="muted small">confidence: {f.confidence}</span>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

const STATUS_LABEL = { consistent: 'Consistent', inconsistent: 'Mismatch', partial: 'Partial', single_source: 'Single source' } as const;

function ComparisonTab({ result }: { result: AnalysisResult }) {
  const rows = result.comparison;
  if (!rows.length) return <EmptyState>No attribute was found in more than one document, so there is nothing to compare side by side.</EmptyState>;
  const labels = rows[0]!.cells.map((c) => c.documentLabel);
  const tsv = () =>
    [['Field', ...labels.map((l) => `${l} ${result.documents.find((d) => d.label === l)?.filename ?? ''}`), 'Status'].join('\t'),
      ...rows.map((r) => [r.label, ...r.cells.map((c) => c.value ?? ''), STATUS_LABEL[r.status]].join('\t'))].join('\n');
  return (
    <div>
      <div className="row between section-head">
        <span className="muted small">Cell values are extracted facts; the status is computed by comparing normalised values.</span>
        <CopyButton label="Copy table (TSV)" getText={tsv} />
      </div>
      <div className="table-wrap">
        <table className="cmp">
          <thead>
            <tr>
              <th>Field</th>
              {labels.map((l) => (
                <th key={l}>
                  <DocBadge label={l} /> <span className="th-file">{result.documents.find((d) => d.label === l)?.filename}</span>
                </th>
              ))}
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.field + r.label} className={`st-${r.status}`}>
                <td>
                  <div className="field-label">{r.label}</div>
                  <code className="muted small">{r.field}</code>
                  {r.note && <div className="note small">AI note: {r.note}</div>}
                </td>
                {r.cells.map((c) => (
                  <td key={c.documentLabel}>
                    {c.value ?? <span className="muted">—</span>}
                    <div>{c.factIds.map((id) => <FactChip key={id} id={id} />)}</div>
                  </td>
                ))}
                <td>
                  <span className={`status st-${r.status}`}>{STATUS_LABEL[r.status]}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function FactsTab({ result }: { result: AnalysisResult }) {
  return (
    <div className="stack">
      {result.perDocument.map((d) => {
        const doc = result.documents.find((x) => x.label === d.documentLabel);
        const tsv = () => ['Fact\tField\tValue\tQuote\tVerified', ...d.facts.map((f) => `${f.id}\t${f.label}\t${f.value}\t${f.quote}\t${f.verified}`)].join('\n');
        return (
          <div key={d.documentLabel} className="doc-facts">
            <div className="row between section-head">
              <h3>
                <DocBadge label={d.documentLabel} /> {doc?.filename} <span className="muted small">· {d.documentType}</span>
              </h3>
              <CopyButton getText={tsv} />
            </div>
            {d.summary && <p className="muted small">{d.summary} <OriginTag origin="ai_interpretation" /></p>}
            {d.facts.length === 0 ? (
              <EmptyState>No facts extracted.</EmptyState>
            ) : (
              <div className="table-wrap">
                <table className="facts">
                  <thead>
                    <tr><th>Id</th><th>Field</th><th>Value</th><th>Source quote</th><th></th></tr>
                  </thead>
                  <tbody>
                    {d.facts.map((f) => (
                      <tr key={f.id}>
                        <td><FactChip id={f.id} /></td>
                        <td>{f.label}<div><code className="muted small">{f.field}</code> <span className="cat">{f.category}</span></div></td>
                        <td className="val">{f.value}</td>
                        <td className="quote">“{f.quote}”{f.chunkId && <span className="muted small"> · {f.chunkId}</span>}</td>
                        <td>{f.verified ? <span className="ok" title="Quote found in source">✓</span> : <span className="bad" title="Quote not found in source text">⚠</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {d.missingInformation.length > 0 && (
              <div className="small"><strong>Not found in this document:</strong> {d.missingInformation.join('; ')}</div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function DocumentsTab({ result }: { result: AnalysisResult }) {
  return (
    <div className="table-wrap">
      <table className="docs">
        <thead>
          <tr><th>Ref</th><th>File</th><th>Type</th><th>Size</th><th>Status</th><th>Details</th></tr>
        </thead>
        <tbody>
          {result.documents.map((d) => (
            <tr key={d.label}>
              <td>{d.status === 'processed' ? <DocBadge label={d.label} /> : d.label}</td>
              <td>{d.filename}<div className="muted small mono" title="SHA-256">{d.sha256.slice(0, 16)}…</div></td>
              <td>{d.kind ?? '—'}</td>
              <td>{formatBytes(d.sizeBytes)}</td>
              <td><span className={`status ${d.status === 'processed' ? 'st-consistent' : 'st-inconsistent'}`}>{d.status}</span></td>
              <td className="small">
                {d.error ?? `${d.charCount.toLocaleString()} chars · ${d.chunkCount} chunk(s)${d.truncated ? ' · truncated' : ''}`}
                {d.warnings.map((w) => <div key={w} className="text-warn">{w}</div>)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
