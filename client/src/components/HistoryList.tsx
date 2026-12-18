import type { AnalysisListItem } from '@workbench/shared';

interface Props {
  items: AnalysisListItem[];
  activeId: string | null;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
}

export function HistoryList({ items, activeId, onOpen, onDelete }: Props) {
  return (
    <aside className="panel history">
      <div className="panel-head">
        <h2>History</h2>
      </div>
      {items.length === 0 && <div className="muted small">Past analyses will appear here.</div>}
      <ul>
        {items.map((i) => (
          <li key={i.analysisId} className={`${i.analysisId === activeId ? 'active' : ''} ${i.status === 'failed' ? 'failed' : ''}`}>
            <button
              className="history-item"
              disabled={i.status === 'failed'}
              onClick={() => onOpen(i.analysisId)}
              title={i.status === 'failed' ? 'This analysis failed' : 'Open'}
            >
              <span className="history-prompt">{i.prompt}</span>
              <span className="muted small">
                {new Date(i.createdAt).toLocaleString()} · {i.documentCount} docs ·{' '}
                {i.status === 'failed' ? 'failed' : `${i.findingCount} findings`}
              </span>
            </button>
            <button className="btn btn-ghost btn-sm" aria-label="Delete analysis" onClick={() => onDelete(i.analysisId)}>
              🗑
            </button>
          </li>
        ))}
      </ul>
    </aside>
  );
}
