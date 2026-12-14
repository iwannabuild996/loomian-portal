import { describe, expect, it } from 'vitest';
import { parseCurl, parseReceivedOn, readPage, shellSplit, toRow } from './parse';

const URL_ = 'https://www.99acres.com/seller-aggregator/my99/response/getAllResponsesV3?currentPage=1';
const paste = `curl --url '${URL_}' \\
  -H 'authorizationtoken: abc.def' \\
  -H 'sec-ch-ua: "Chromium";v="158"' \\
  -H 'x-other: dropped' \\
  -b $'a=1; b=it\\'s\\u0021'`;

describe('parseCurl', () => {
  it('keeps the login headers and cookies only', () => {
    expect(parseCurl(paste)).toEqual({ authorizationtoken: 'abc.def', 'sec-ch-ua': '"Chromium";v="158"', cookie: "a=1; b=it's!" });
  });

  it('accepts the Windows line endings', () => {
    expect(parseCurl(paste.replace(/\n/g, '\r\n')).authorizationtoken).toBe('abc.def');
  });

  it('rejects other pastes', () => {
    expect(() => parseCurl('fetch("https://www.99acres.com")')).toThrow('starting with "curl"');
    expect(() => parseCurl(paste.replace('www.99acres.com', 'evil.example'))).toThrow('not the "getAllResponsesV3"');
    expect(() => parseCurl(paste.replace('authorizationtoken', 'nope'))).toThrow('authorizationtoken');
    expect(() => parseCurl('curl ^"https://x^"')).toThrow('bash');
    expect(() => shellSplit("curl 'abc")).toThrow('cut off');
  });
});

describe('parseReceivedOn', () => {
  const now = new Date('2026-12-10T20:00:00Z'); // already the 11th in India

  it('reads relative and written dates', () => {
    expect(parseReceivedOn('Today', now)).toBe('2026-12-11');
    expect(parseReceivedOn('Yesterday', now)).toBe('2026-12-10');
    expect(parseReceivedOn('07 Dec, 2026', now)).toBe('2026-12-07');
    expect(parseReceivedOn('soon', now)).toBeNull();
  });
});

describe('responses', () => {
  it('maps a record to a row, tolerating missing parts', () => {
    const { records, total } = readPage({
      data: {
        paging: { totalResultsCount: 1 },
        tupples: { '91-9000000000': { contactDetails: { name: 'A', phone: '+91-9000000000', email: '' }, leadScore: '2.0', count: 3 } },
      },
    });
    expect(total).toBe(1);
    const row = toRow(...records[0], new Date('2026-12-11T00:00:00Z'));
    expect(row).toMatchObject({ response_key: '91-9000000000', name: 'A', email: null, lead_score: 2, enquiry_count: 3, bedrooms: null });
    expect(row).not.toHaveProperty('received_on');
  });

  it('says what a reply without leads contained, but not nested details', () => {
    const reply = { responseStatus: 'ERROR', message: 'Login required', data: { code: 7, user: { name: 'Anil' } } };
    expect(() => readPage(reply)).toThrow('responseStatus=ERROR, message=Login required, data.code=7, data.user={…}');
    expect(() => readPage(reply)).not.toThrow('Anil');
    expect(() => readPage({})).toThrow('It replied: {}');
  });
});
