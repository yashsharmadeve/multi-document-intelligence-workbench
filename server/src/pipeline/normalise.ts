/** Value normalisation used to decide whether two extracted values "say the same thing". */

const ABBREVIATIONS: Record<string, string> = {
  st: 'street',
  rd: 'road',
  ave: 'avenue',
  ln: 'lane',
  apt: 'apartment',
  ltd: 'limited',
  inc: 'incorporated',
  co: 'company',
  dr: 'drive',
};

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** Parse a monetary/numeric value like "£1,250,000.00", "USD 1.2m", "(4,500)". Returns null if not numeric. */
export function parseNumber(value: string): number | null {
  const v = value.trim().toLowerCase();
  const m = v.match(/^\(?\s*(?:[a-z]{3}\s*)?[£$€₹]?\s*(-?[\d,]*\.?\d+)\s*(k|m|mn|million|bn|billion|thousand)?\s*(?:[a-z]{3})?\s*\)?$/);
  if (!m || !m[1]) return null;
  let n = Number(m[1].replace(/,/g, ''));
  if (Number.isNaN(n)) return null;
  const mult = m[2];
  if (mult === 'k' || mult === 'thousand') n *= 1e3;
  else if (mult === 'm' || mult === 'mn' || mult === 'million') n *= 1e6;
  else if (mult === 'bn' || mult === 'billion') n *= 1e9;
  if (v.startsWith('(') && v.endsWith(')')) n = -n;
  return n;
}

/** Parse common date formats into YYYY-MM-DD. Day-first is assumed for ambiguous numeric dates (dd/mm/yyyy). */
export function parseDate(value: string): string | null {
  const v = value.trim().toLowerCase().replace(/(\d)(st|nd|rd|th)\b/g, '$1').replace(/,/g, ' ').replace(/\s+/g, ' ');
  const pad = (n: number) => String(n).padStart(2, '0');
  const valid = (y: number, mo: number, d: number) =>
    y > 1800 && y < 2200 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31 ? `${y}-${pad(mo)}-${pad(d)}` : null;

  let m = v.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) return valid(+m[1]!, +m[2]!, +m[3]!);
  m = v.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (m) return valid(+m[3]!, +m[2]!, +m[1]!);
  m = v.match(/^(\d{1,2}) ([a-z]{3})[a-z]* (\d{4})$/);
  if (m) return valid(+m[3]!, MONTHS.indexOf(m[2]!) + 1, +m[1]!);
  m = v.match(/^([a-z]{3})[a-z]* (\d{1,2}) (\d{4})$/);
  if (m) return valid(+m[3]!, MONTHS.indexOf(m[1]!) + 1, +m[2]!);
  return null;
}

/** Canonical comparison key for a value. */
export function normaliseValue(value: string): string {
  const date = parseDate(value);
  if (date) return `date:${date}`;
  const num = parseNumber(value);
  if (num !== null) return `num:${num}`;
  return (
    'str:' +
    value
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => ABBREVIATIONS[w] ?? w)
      .join(' ')
  );
}

export function valuesEquivalent(a: string, b: string): boolean {
  return normaliseValue(a) === normaliseValue(b);
}

/** Whitespace/case-insensitive check that a quote really occurs in the source text. */
export function quoteAppearsIn(quote: string, source: string): boolean {
  const squash = (s: string) =>
    s
      .toLowerCase()
      .replace(/[\u2018\u2019\u201C\u201D"'`]/g, '')
      .replace(/[|—–-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  const q = squash(quote);
  if (q.length < 2) return false;
  return squash(source).includes(q);
}
