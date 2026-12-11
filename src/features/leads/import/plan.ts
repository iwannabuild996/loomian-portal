import { read, utils } from 'xlsx';
import { COUNTRY_CODES, isValidPhone, normalizeNumber } from '../../../lib/phone';
import { CATEGORY_LABEL, COMPLETION_LABEL, PROJECT_TYPE_LABEL, QUALITY_LABEL, type Phone } from '../types';

export const MAX_ROWS = 1000;

type Option = { id: string; name: string };

export type Lookups = {
  sources: Option[];
  locations: Option[];
  builders: Option[];
  assignees: { id: string; full_name: string | null; email: string | null }[];
};

/** Applied to rows that leave the matching column empty. */
export type Defaults = { sourceIds: string[]; assigneeIds: string[] };

/** One lead in the shape the import_leads database function expects. */
export type LeadRequest = {
  row: number;
  name: string;
  email: string;
  phones: Phone[];
  assignee_ids: string[];
  lead: Record<string, unknown>;
};

export type RowPlan = LeadRequest & { errors: string[] };

export type Plan = { rows: RowPlan[]; errors: string[]; warnings: string[] };

/** Template columns, in order, with the other headings accepted for each. */
const COLUMNS = {
  name: ['full name', 'contact name', 'lead name'],
  phone: ['phone number', 'mobile', 'mobile number', 'contact number'],
  alt_phone: ['alternate phone', 'phone 2'],
  whatsapp: ['has whatsapp'],
  email: ['email address', 'email id'],
  enquiry: [],
  source: ['lead source', 'sources'],
  project_type: ['project types', 'property type'],
  kind: ['category', 'categories'],
  looking_for: ['project status', 'completion type'],
  budget_min_lakhs: ['budget from', 'budget min'],
  budget_max_lakhs: ['budget to', 'budget max', 'budget'],
  locations: ['location', 'preferred locations'],
  builders: ['builder', 'allocated builders'],
  quality: ['lead quality'],
  requirement: ['requirements'],
  remarks: ['notes', 'comments'],
  assigned_to: ['assignee', 'assigned'],
} satisfies Record<string, string[]>;

type Column = keyof typeof COLUMNS;

const options = (labels: Record<string, string>) => Object.values(labels).join(', ');
const SEVERAL = 'Separate several with a semicolon.';

/** What to write in each column, shown on the import page. */
export const COLUMN_GUIDE: Record<Column, string> = {
  name: 'Required.',
  phone: 'Required. Without a country code it is read as Indian (+91); for other countries write it, e.g. +971 50 123 4567.',
  alt_phone: 'A second number, same format.',
  whatsapp: 'yes or no: whether the first number is on WhatsApp.',
  email: 'An email address.',
  enquiry: 'Free text.',
  source: `A lead source that already exists. ${SEVERAL}`,
  project_type: `${options(PROJECT_TYPE_LABEL)}. ${SEVERAL}`,
  kind: `${options(CATEGORY_LABEL)}. ${SEVERAL}`,
  looking_for: `${options(COMPLETION_LABEL)}. ${SEVERAL}`,
  budget_min_lakhs: 'A number of lakhs, e.g. 70.',
  budget_max_lakhs: 'A number of lakhs, not less than the start.',
  locations: `A location that already exists. ${SEVERAL}`,
  builders: `A builder that already exists. ${SEVERAL}`,
  quality: `${options(QUALITY_LABEL)}. Empty means ${QUALITY_LABEL.warm}.`,
  requirement: 'Free text.',
  remarks: 'Free text.',
  assigned_to: `Email or full name of a user. ${SEVERAL}`,
};

export const TEMPLATE = [
  Object.keys(COLUMNS).join(','),
  'Sample Anil,+91 98470 12345,,yes,anil@example.com,Looking for a 3BHK,,Apartment,Project,Off-plan,70,90,,,Hot,Near a school,Call after 6 pm,',
  'Sample Fathima,+971 50 123 4567,9847011111,no,,Villa or apartment,,Villa; Apartment,Project; Resale,Ready to move in,,150,,,Warm,,,',
  'Sample Joseph,9847022222,,,,,,,,,,,,,,,,',
  '',
].join('\n');

const squash = (s: unknown) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const lower = (s: unknown) => String(s ?? '').trim().toLowerCase();

const HEADINGS = new Map<string, Column>(
  (Object.entries(COLUMNS) as [Column, string[]][]).flatMap(([col, aliases]) => [col, ...aliases].map((a) => [squash(a), col] as const)),
);

/** UTF-8 or UTF-16 (ad platforms often export the latter). */
export function decodeFile(buffer: ArrayBuffer): string {
  const [a, b] = new Uint8Array(buffer);
  const encoding = a === 0xff && b === 0xfe ? 'utf-16le' : a === 0xfe && b === 0xff ? 'utf-16be' : 'utf-8';
  return new TextDecoder(encoding).decode(buffer);
}

/** Cells as text exactly as written, so phone numbers and dates are not reinterpreted. */
export function parseCsv(text: string): string[][] {
  const book = read(text.replace(/^\uFEFF/, ''), { type: 'string', raw: true });
  const rows = utils.sheet_to_json<unknown[]>(book.Sheets[book.SheetNames[0]], { header: 1, raw: false, defval: '', blankrows: true });
  return rows.map((r) => r.map((c) => String(c).trim()));
}

/**
 * "+971 50 123 4567" keeps its country code; a bare 10-digit number (or 91 followed by 10 digits)
 * is taken as Indian. Anything else is rejected rather than guessed.
 */
export function parsePhone(input: string): { country_code: string; number: string } | null {
  const s = input.trim().replace(/^p:/i, '').trim().replace(/^00/, '+');
  if (!/^\+?[\d\s().-]+$/.test(s)) return null;
  if (s.startsWith('+')) {
    const digits = s.replace(/\D/g, '');
    const code = COUNTRY_CODES.map((c) => c.code.slice(1))
      .sort((a, b) => b.length - a.length)
      .find((c) => digits.startsWith(c));
    if (!code) return null;
    const country_code = `+${code}`;
    const number = normalizeNumber(digits.slice(code.length));
    if (country_code === '+91' && number.length !== 10) return null;
    return isValidPhone(country_code, number) ? { country_code, number } : null;
  }
  let number = normalizeNumber(s);
  if (number.length === 12 && number.startsWith('91')) number = number.slice(2);
  return number.length === 10 ? { country_code: '+91', number } : null;
}

const splitList = (v: string) => v.split(/[;|,]/).map((x) => x.trim()).filter(Boolean);

/** Matches a cell holding one or more names against a list. A whole-cell match wins, so names may contain commas. */
function matchList(value: string, find: (name: string) => string | undefined, what: string, errors: string[]): string[] {
  if (!value) return [];
  const whole = find(value);
  if (whole) return [whole];
  const ids: string[] = [];
  for (const part of splitList(value)) {
    const id = find(part);
    if (id) ids.push(id);
    else errors.push(`${what} "${part}" not found`);
  }
  return [...new Set(ids)];
}

const byName = (options: Option[]) => {
  const map = new Map(options.map((o) => [lower(o.name), o.id]));
  return (name: string) => map.get(lower(name));
};

/** Accepts either the label shown in the app ("Ready to move in") or the stored value ("ready_to_move"). */
const byLabel = (labels: Record<string, string>) => {
  const map = new Map(Object.entries(labels).flatMap(([value, label]) => [[squash(value), value], [squash(label), value]]));
  return (name: string) => map.get(squash(name));
};

export function buildPlan(table: string[][], lookups: Lookups, defaults: Defaults): Plan {
  const plan: Plan = { rows: [], errors: [], warnings: [] };
  const [header = [], ...body] = table;

  const index = new Map<Column, number>();
  header.forEach((h, i) => {
    const col = HEADINGS.get(squash(h));
    if (!col) {
      if (h) plan.warnings.push(`Column "${h}" is not recognised and will be ignored`);
    } else if (index.has(col)) plan.errors.push(`Two columns are both read as "${col}"`);
    else index.set(col, i);
  });
  for (const col of ['name', 'phone'] as const) if (!index.has(col)) plan.errors.push(`The file needs a "${col}" column`);
  if (plan.errors.length) return plan;

  const findSource = byName(lookups.sources);
  const findLocation = byName(lookups.locations);
  const findBuilder = byName(lookups.builders);
  const findAssignee = (name: string) => {
    const q = lower(name);
    const byEmail = lookups.assignees.find((a) => lower(a.email) === q);
    if (byEmail) return byEmail.id;
    const named = lookups.assignees.filter((a) => lower(a.full_name) === q);
    return named.length === 1 ? named[0].id : undefined;
  };

  body.forEach((cells, i) => {
    if (cells.every((c) => !c)) return;
    const errors: string[] = [];
    const get = (col: Column) => cells[index.get(col) ?? -1] ?? '';

    const name = get('name');
    if (!name) errors.push('name is required');

    const email = get('email');
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.push(`"${email}" is not an email address`);

    const wa = squash(get('whatsapp'));
    const hasWhatsapp = ['yes', 'y', 'true', '1'].includes(wa);
    if (wa && !hasWhatsapp && !['no', 'n', 'false', '0'].includes(wa)) errors.push('whatsapp must be yes or no');

    const phones: Phone[] = [];
    const written = [get('phone'), get('alt_phone')].flatMap((v) => v.split(/[;|,/]/)).map((v) => v.trim()).filter(Boolean);
    if (!get('phone')) errors.push('phone is required');
    for (const value of written) {
      const p = parsePhone(value);
      if (!p) errors.push(`"${value}" is not a valid phone number (use a country code like +971 for numbers outside India)`);
      else if (!phones.some((x) => x.country_code === p.country_code && x.number === p.number)) {
        phones.push({ ...p, has_whatsapp: hasWhatsapp && phones.length === 0 });
      }
    }

    const budget = (col: 'budget_min_lakhs' | 'budget_max_lakhs') => {
      const v = get(col);
      if (!v) return null;
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0 || n >= 1e8) {
        errors.push(`${col}: "${v}" must be a number of lakhs, e.g. 75`);
        return null;
      }
      return n;
    };
    const min = budget('budget_min_lakhs');
    const max = budget('budget_max_lakhs');
    if (min != null && max != null && max < min) errors.push('budget end must not be less than the start');

    const quality = get('quality') ? byLabel(QUALITY_LABEL)(get('quality')) : 'warm';
    if (!quality) errors.push(`quality "${get('quality')}" must be Hot, Warm or Cold`);

    const sourceIds = matchList(get('source'), findSource, 'lead source', errors);
    const assigneeIds = matchList(get('assigned_to'), findAssignee, 'assignee', errors);

    plan.rows.push({
      row: i + 2,
      name,
      email,
      phones,
      assignee_ids: get('assigned_to') ? assigneeIds : defaults.assigneeIds,
      lead: {
        enquiry: get('enquiry'),
        lead_source_ids: get('source') ? sourceIds : defaults.sourceIds,
        project_types: matchList(get('project_type'), byLabel(PROJECT_TYPE_LABEL), 'project type', errors),
        categories: matchList(get('kind'), byLabel(CATEGORY_LABEL), 'kind', errors),
        completion_types: matchList(get('looking_for'), byLabel(COMPLETION_LABEL), 'looking for', errors),
        budget_min_lakhs: min,
        budget_max_lakhs: max,
        location_ids: matchList(get('locations'), findLocation, 'location', errors),
        builder_ids: matchList(get('builders'), findBuilder, 'builder', errors),
        enquired_builder_ids: [],
        quality: quality ?? 'warm',
        requirement: get('requirement'),
        remarks: get('remarks'),
      },
      errors,
    });
  });

  if (!plan.rows.length) plan.errors.push('There are no leads in the file.');
  if (plan.rows.length > MAX_ROWS) plan.errors.push(`The file has ${plan.rows.length} leads; import at most ${MAX_ROWS} at a time.`);
  return plan;
}

export const phoneKeys = (row: LeadRequest) => row.phones.map((p) => p.country_code + p.number);

/** Row numbers whose phone already belongs to a contact, or to an earlier row of the file. */
export function findDuplicates(rows: RowPlan[], existing: Set<string>): Map<number, string> {
  const seen = new Map<string, number>();
  const out = new Map<number, string>();
  for (const r of rows) {
    const keys = phoneKeys(r);
    const known = keys.find((k) => existing.has(k));
    const earlier = keys.map((k) => seen.get(k)).find((n) => n !== undefined);
    if (known) out.set(r.row, `${known} is already a contact`);
    else if (earlier !== undefined) out.set(r.row, `same phone as row ${earlier}`);
    for (const k of keys) if (!seen.has(k)) seen.set(k, r.row);
  }
  return out;
}
