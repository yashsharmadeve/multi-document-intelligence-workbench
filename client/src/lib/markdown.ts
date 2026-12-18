import type { AnalysisResult, Finding } from '@workbench/shared';

const esc = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ');

function findingLines(findings: Finding[]): string[] {
  return findings.map(
    (f) =>
      `- **[${f.severity.toUpperCase()}] ${f.title}** — ${f.description} _(Sources: ${f.documentLabels.join(', ')}${
        f.factIds.length ? `; facts ${f.factIds.join(', ')}` : ''
      }; confidence ${f.confidence})_`,
  );
}

/** Export the full result as Markdown, preserving document references for every item. */
export function resultToMarkdown(r: AnalysisResult): string {
  const out: string[] = [];
  out.push(`# Document analysis`, '', `**Instruction:** ${r.prompt}`, `**Analysed:** ${new Date(r.createdAt).toLocaleString()} · ${r.provider} (${r.model})`, '');

  out.push('## Documents', '| Ref | File | Status | Notes |', '|---|---|---|---|');
  for (const d of r.documents)
    out.push(`| ${d.label} | ${esc(d.filename)} | ${d.status} | ${esc(d.error ?? d.warnings.join('; '))} |`);

  out.push('', '## Summary _(AI interpretation)_', r.summary.text, '', `_Sources: ${r.summary.documentLabels.join(', ')}_`);

  const sections: [string, Finding['type'][]][] = [
    ['Discrepancies', ['discrepancy']],
    ['Missing information', ['missing_information']],
    ['Risks & insights', ['risk', 'insight']],
  ];
  for (const [title, types] of sections) {
    const fs = r.findings.filter((f) => types.includes(f.type));
    if (fs.length) out.push('', `## ${title} _(AI interpretation)_`, ...findingLines(fs));
  }

  if (r.comparison.length) {
    const labels = r.comparison[0]!.cells.map((c) => c.documentLabel);
    out.push('', '## Comparison _(values are extracted facts)_', `| Field | ${labels.join(' | ')} | Status |`, `|---|${labels.map(() => '---|').join('')}---|`);
    for (const row of r.comparison)
      out.push(`| ${esc(row.label)} | ${row.cells.map((c) => esc(c.value ?? '—')).join(' | ')} | ${row.status} |`);
  }

  out.push('', '## Extracted facts');
  for (const d of r.perDocument) {
    const doc = r.documents.find((x) => x.label === d.documentLabel);
    out.push('', `### ${d.documentLabel} — ${doc?.filename ?? ''} (${d.documentType})`, '| Fact | Field | Value | Source quote | Verified |', '|---|---|---|---|---|');
    for (const f of d.facts) out.push(`| ${f.id} | ${esc(f.label)} | ${esc(f.value)} | "${esc(f.quote)}" | ${f.verified ? 'yes' : 'NO'} |`);
  }

  if (r.warnings.length) out.push('', '## Warnings', ...r.warnings.map((w) => `- ${w}`));
  return out.join('\n');
}

export function findingsToMarkdown(findings: Finding[]): string {
  return findingLines(findings).join('\n');
}
