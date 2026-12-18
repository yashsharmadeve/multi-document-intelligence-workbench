import { useRef, useState, type DragEvent } from 'react';
import type { ServerConfigInfo } from '@workbench/shared';
import { ACCEPTED_EXTENSIONS } from '@workbench/shared';
import { formatBytes, precheck, type SelectedFile } from '../lib/files';

interface Props {
  files: SelectedFile[];
  onChange: (files: SelectedFile[]) => void;
  config: ServerConfigInfo | null;
  disabled: boolean;
}

export function UploadPanel({ files, onChange, config, disabled }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const maxFiles = config?.maxFiles ?? 10;
  const maxMb = config?.maxFileSizeMb ?? 10;
  const accepted = config?.acceptedExtensions ?? [...ACCEPTED_EXTENSIONS];

  const add = (list: FileList | null) => {
    if (!list) return;
    const incoming = Array.from(list)
      .filter((f) => !files.some((x) => x.file.name === f.name && x.file.size === f.size))
      .map((file) => ({ id: crypto.randomUUID(), file, problem: precheck(file, maxMb, accepted) }));
    onChange([...files, ...incoming].slice(0, maxFiles));
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (!disabled) add(e.dataTransfer.files);
  };

  return (
    <section className="panel">
      <div className="panel-head">
        <h2>1. Documents</h2>
        <span className="muted small">
          {files.length}/{maxFiles} · max {maxMb} MB each
        </span>
      </div>
      <div
        className={`dropzone ${dragging ? 'dragging' : ''} ${disabled ? 'disabled' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        onClick={() => !disabled && input.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && input.current?.click()}
      >
        <div className="dz-icon">⇪</div>
        <div>
          <strong>Drop files here</strong> or click to browse
        </div>
        <div className="muted small">
          {accepted.join(' ')}
          {config && !config.ocrEnabled ? ' (image OCR disabled)' : ''}
        </div>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          accept={accepted.join(',')}
          onChange={(e) => {
            add(e.target.files);
            e.target.value = '';
          }}
        />
      </div>

      {files.length > 0 && (
        <ul className="file-list">
          {files.map((f, i) => (
            <li key={f.id} className={f.problem ? 'has-problem' : ''}>
              <span className="file-ref">D{i + 1}</span>
              <span className="file-name" title={f.file.name}>{f.file.name}</span>
              <span className="muted small">{formatBytes(f.file.size)}</span>
              {f.problem && <span className="file-problem">{f.problem}</span>}
              <button
                className="btn btn-ghost btn-sm"
                disabled={disabled}
                aria-label={`Remove ${f.file.name}`}
                onClick={() => onChange(files.filter((x) => x.id !== f.id))}
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
