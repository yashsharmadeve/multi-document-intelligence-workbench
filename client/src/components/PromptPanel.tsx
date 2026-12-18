export const EXAMPLE_PROMPTS = [
  'Compare the information across all uploaded documents.',
  'Identify inconsistencies between the application form and supporting documents.',
  'Extract key dates, obligations, financial values, and missing information.',
  'Compare the financial position of the companies represented in the documents.',
  'Highlight discrepancies in names, addresses, licence details, or revenue figures.',
];

interface Props {
  value: string;
  onChange: (v: string) => void;
  maxChars: number;
  disabled: boolean;
}

export function PromptPanel({ value, onChange, maxChars, disabled }: Props) {
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>2. Analysis instruction</h2>
        <span className={`small ${value.length > maxChars ? 'text-danger' : 'muted'}`}>
          {value.length}/{maxChars}
        </span>
      </div>
      <textarea
        className="prompt"
        rows={4}
        value={value}
        disabled={disabled}
        maxLength={maxChars}
        placeholder="Describe what you want to know, e.g. “Highlight discrepancies in names, addresses and revenue figures.”"
        onChange={(e) => onChange(e.target.value)}
      />
      <div className="chips">
        {EXAMPLE_PROMPTS.map((p) => (
          <button key={p} type="button" className="chip" disabled={disabled} onClick={() => onChange(p)}>
            {p}
          </button>
        ))}
      </div>
    </section>
  );
}
