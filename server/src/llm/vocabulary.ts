import type { FactCategory } from '@workbench/shared';

/**
 * Canonical field names. Using the same snake_case keys across documents is what lets the
 * server line facts up in a comparison table without asking the LLM to invent values.
 */
export const CANONICAL_FIELDS: Record<string, { category: FactCategory; synonyms: string[] }> = {
  full_name: { category: 'identity', synonyms: ['name', 'applicant name', 'name of applicant', 'customer name', 'account holder', 'account name', 'licence holder', 'license holder', 'holder name', 'director', 'director name'] },
  date_of_birth: { category: 'identity', synonyms: ['dob', 'birth date', 'd.o.b'] },
  national_id: { category: 'identity', synonyms: ['id number', 'national id number', 'passport number', 'pan'] },
  address: { category: 'address', synonyms: ['residential address', 'home address', 'current address', 'correspondence address'] },
  business_address: { category: 'address', synonyms: ['registered address', 'registered office', 'registered office address', 'premises address', 'trading address'] },
  postcode: { category: 'address', synonyms: ['post code', 'postal code', 'zip', 'zip code', 'pin code', 'pincode'] },
  email: { category: 'contact', synonyms: ['email address', 'e-mail'] },
  phone: { category: 'contact', synonyms: ['phone number', 'telephone', 'mobile', 'mobile number', 'contact number'] },
  company_name: { category: 'identity', synonyms: ['business name', 'company', 'trading name', 'legal name', 'employer', 'employer name', 'entity name'] },
  company_registration_number: { category: 'identity', synonyms: ['registration number', 'company number', 'company registration no', 'crn', 'cin'] },
  licence_number: { category: 'licence', synonyms: ['food business licence number', 'business licence number', 'license number', 'licence no', 'license no', 'driving licence number', 'licence id'] },
  licence_type: { category: 'licence', synonyms: ['license type', 'licence class', 'license class', 'category'] },
  licence_issue_date: { category: 'date', synonyms: ['issue date', 'date of issue', 'issued on'] },
  licence_expiry_date: { category: 'date', synonyms: ['expiry date', 'expiration date', 'valid until', 'date of expiry', 'expires'] },
  application_date: { category: 'date', synonyms: ['date of application', 'date submitted', 'submission date'] },
  annual_revenue: { category: 'financial', synonyms: ['revenue', 'annual turnover', 'turnover', 'total revenue', 'declared annual revenue', 'annual income', 'gross income'] },
  net_profit: { category: 'financial', synonyms: ['profit', 'net income', 'profit after tax'] },
  total_assets: { category: 'financial', synonyms: ['assets'] },
  total_liabilities: { category: 'financial', synonyms: ['liabilities'] },
  cash_balance: { category: 'financial', synonyms: ['cash', 'cash and equivalents', 'cash at bank'] },
  loan_amount_requested: { category: 'financial', synonyms: ['loan amount', 'amount requested', 'requested amount', 'facility amount'] },
  employee_count: { category: 'other', synonyms: ['employees', 'number of employees', 'headcount'] },
  financial_year_end: { category: 'date', synonyms: ['year end', 'fiscal year end', 'reporting period end', 'period end'] },
};

const SYNONYM_INDEX = new Map<string, string>();
for (const [field, def] of Object.entries(CANONICAL_FIELDS)) {
  SYNONYM_INDEX.set(field.replace(/_/g, ' '), field);
  for (const s of def.synonyms) SYNONYM_INDEX.set(s, field);
}

export function toSnakeCase(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80) || 'field';
}

/** Map a free-text label to a canonical field name when possible. */
export function canonicalField(label: string): string {
  const key = label.toLowerCase().replace(/[_:]+/g, ' ').replace(/[^a-z0-9 .]/g, ' ').replace(/\s+/g, ' ').trim();
  return SYNONYM_INDEX.get(key) ?? SYNONYM_INDEX.get(key.replace(/\./g, '')) ?? toSnakeCase(label);
}

export function categoryForField(field: string, value: string): FactCategory {
  const known = CANONICAL_FIELDS[field];
  if (known) return known.category;
  const f = field.toLowerCase();
  if (/(date|expiry|issued|deadline|due)/.test(f)) return 'date';
  if (/(revenue|income|profit|amount|balance|asset|liabilit|cost|price|fee|salary|turnover|ebitda|debt|cash)/.test(f)) return 'financial';
  if (/(address|street|city|postcode|country)/.test(f)) return 'address';
  if (/(licen[cs]e|permit|certificate)/.test(f)) return 'licence';
  if (/(shall|must|oblig|covenant|term|condition|payment_terms)/.test(f)) return 'obligation';
  if (/(email|phone|mobile)/.test(f)) return 'contact';
  if (/[£$€₹]|\b(usd|gbp|eur|inr)\b/i.test(value)) return 'financial';
  return 'other';
}
