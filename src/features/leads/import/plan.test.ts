import { describe, expect, it } from 'vitest';
import { buildPlan, decodeFile, findDuplicates, parseCsv, parsePhone, TEMPLATE, type Defaults, type Lookups } from './plan';

const lookups: Lookups = {
  sources: [{ id: 's1', name: 'Walk-in' }, { id: 's2', name: 'Meta Ads' }],
  locations: [{ id: 'l1', name: 'Kakkanad' }],
  builders: [{ id: 'b1', name: 'Acme' }],
  assignees: [{ id: 'u1', full_name: 'Asha', email: 'asha@example.com' }],
};
const none: Defaults = { sourceIds: [], assigneeIds: [] };
const plan = (csv: string, defaults = none) => buildPlan(parseCsv(csv), lookups, defaults);

describe('parsePhone', () => {
  it('reads Indian and international numbers', () => {
    for (const v of ['9847012345', '098470 12345', '919847012345', '+91 98470-12345', 'p:+919847012345']) {
      expect(parsePhone(v)).toEqual({ country_code: '+91', number: '9847012345' });
    }
    expect(parsePhone('+971 50 123 4567')).toEqual({ country_code: '+971', number: '501234567' });
    expect(parsePhone('00971501234567')).toEqual({ country_code: '+971', number: '501234567' });
  });
  it('rejects what it cannot be sure of', () => {
    for (const v of ['12345', '9.19847E+11', '501234567', '+999 1234567', '+91 12345', 'call me']) expect(parsePhone(v)).toBeNull();
  });
});

describe('buildPlan', () => {
  it('accepts the template', () => {
    const p = plan(TEMPLATE);
    expect(p.errors).toEqual([]);
    expect(p.warnings).toEqual([]);
    expect(p.rows).toHaveLength(3);
    expect(p.rows.flatMap((r) => r.errors)).toEqual([]);
  });

  it('maps names to ids and applies defaults to empty cells only', () => {
    const p = plan(
      'Full Name,Mobile,Lead Source,Assigned to,Location,Project Type,Project status\n' +
        'A,9847012345,"walk-in; Meta Ads",asha@example.com,kakkanad,Villa;apartment,Ready to move in\n' +
        'B,9847012346,,,,,\n',
      { sourceIds: ['s2'], assigneeIds: [] },
    );
    expect(p.rows[0]).toMatchObject({
      errors: [],
      assignee_ids: ['u1'],
      lead: { lead_source_ids: ['s1', 's2'], location_ids: ['l1'], project_types: ['villa', 'apartment'], completion_types: ['ready_to_move'], quality: 'warm' },
    });
    expect(p.rows[1]).toMatchObject({ errors: [], assignee_ids: [], lead: { lead_source_ids: ['s2'] } });
  });

  it('reports problems against the file row, skipping blank lines', () => {
    const p = plan('name,phone,source,budget_min_lakhs,budget_max_lakhs\n\n,123,Radio,90,70\n');
    expect(p.rows).toHaveLength(1);
    expect(p.rows[0].row).toBe(3);
    const errors = p.rows[0].errors.join('\n');
    expect(errors).toMatch(/name is required/);
    expect(errors).toMatch(/"123" is not a valid phone/);
    expect(errors).toMatch(/lead source "Radio"/);
    expect(errors).toMatch(/budget end/);
  });

  it('needs the name and phone columns', () => {
    expect(plan('email\na@b.co\n').errors).toHaveLength(2);
  });

  it('reads a UTF-16 tab-separated export with non-Latin names', () => {
    const text = 'full_name\tphone_number\nഅനിൽ\tp:+919847012345\n';
    const codes = [0xfeff, ...Array.from(text, (c) => c.charCodeAt(0))];
    const bytes = new Uint8Array(codes.flatMap((c) => [c & 0xff, c >> 8]));
    const p = buildPlan(parseCsv(decodeFile(bytes.buffer)), lookups, none);
    expect(p.rows[0]).toMatchObject({ errors: [], name: 'അനിൽ', phones: [{ country_code: '+91', number: '9847012345' }] });
  });

  it('keeps non-Latin text in a UTF-8 file without a byte order mark', () => {
    expect(plan('name,phone\nഅനിൽ,9847012345\n').rows[0].name).toBe('അനിൽ');
  });
});

describe('findDuplicates', () => {
  it('flags known contacts and repeats within the file', () => {
    const { rows } = plan('name,phone\nA,9847012345\nB,9847012346\nC,+91 98470 12346\n');
    const dup = findDuplicates(rows, new Set(['+919847012345']));
    expect([...dup.keys()]).toEqual([2, 4]);
    expect(dup.get(4)).toBe('same phone as row 3');
  });
});
