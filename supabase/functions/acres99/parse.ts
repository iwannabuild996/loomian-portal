// Pure helpers for the acres99 function (no Deno APIs, so they can be unit tested).

export const API_PATH = '/seller-aggregator/my99/response/getAllResponsesV3';

// Only these are kept from a paste; everything else (including the URL) is ignored.
const KEEP = new Set([
  'accept', 'accept-language', 'apitoken', 'authorizationtoken', 'cookie', 'deviceid', 'pagename', 'platform',
  'priority', 'referer', 'sec-ch-ua', 'sec-ch-ua-mobile', 'sec-ch-ua-platform', 'sec-fetch-dest',
  'sec-fetch-mode', 'sec-fetch-site', 'user-agent',
]);

const ANSI: Record<string, string> = { n: '\n', r: '\r', t: '\t', '\\': '\\', "'": "'", '"': '"' };

/** Splits a command the way a POSIX shell would, including the $'...' form Chrome uses. */
export function shellSplit(input: string): string[] {
  const tokens: string[] = [];
  let token = '';
  let started = false;
  let i = 0;
  const unclosed = () => new Error('The cURL command is cut off (a quote is not closed). Copy it again.');

  while (i < input.length) {
    const c = input[i];
    if (/\s/.test(c)) {
      if (started) tokens.push(token);
      token = '';
      started = false;
      i++;
      continue;
    }
    if (c === '\\') {
      // Backslash-newline joins lines; otherwise it escapes the next character.
      const next = input[i + 1] ?? '';
      if (next === '\r' && input[i + 2] === '\n') i += 3;
      else {
        if (next !== '\n') {
          token += next;
          started = true;
        }
        i += 2;
      }
      continue;
    }
    started = true;
    if (c === "'") {
      const end = input.indexOf("'", i + 1);
      if (end < 0) throw unclosed();
      token += input.slice(i + 1, end);
      i = end + 1;
    } else if (c === '"') {
      for (i++; input[i] !== '"'; i++) {
        if (i >= input.length) throw unclosed();
        if (input[i] === '\\' && '"\\$`'.includes(input[i + 1])) i++;
        token += input[i];
      }
      i++;
    } else if (c === '$' && input[i + 1] === "'") {
      for (i += 2; input[i] !== "'"; i++) {
        if (i >= input.length) throw unclosed();
        if (input[i] !== '\\') {
          token += input[i];
          continue;
        }
        const code = /^(?:u([0-9a-fA-F]{4})|x([0-9a-fA-F]{2}))/.exec(input.slice(i + 1, i + 6));
        if (code) {
          token += String.fromCharCode(parseInt(code[1] ?? code[2], 16));
          i += code[0].length;
        } else {
          i++;
          token += ANSI[input[i]] ?? `\\${input[i]}`;
        }
      }
      i++;
    } else {
      token += c;
      i++;
    }
  }
  if (started) tokens.push(token);
  return tokens;
}

/** The login headers from a "Copy as cURL" of the getAllResponsesV3 request. */
export function parseCurl(text: string): Record<string, string> {
  if (/\^"/.test(text)) throw new Error('This is the Windows (cmd) format. In DevTools choose "Copy as cURL (bash)".');
  const tokens = shellSplit(text.trim());
  if (tokens[0] !== 'curl') throw new Error('Paste the whole command, starting with "curl". Use "Copy as cURL", not "Copy as fetch".');

  // The address is checked so that a paste of some other request is caught; it is not otherwise used.
  const isResponses = tokens.some((t) => {
    try {
      const url = new URL(t);
      return url.protocol === 'https:' && url.hostname === 'www.99acres.com' && url.pathname === API_PATH;
    } catch {
      return false;
    }
  });
  if (!isResponses) throw new Error('This is not the "getAllResponsesV3" request from www.99acres.com.');

  const headers: Record<string, string> = {};
  for (let i = 1; i < tokens.length - 1; i++) {
    const flag = tokens[i];
    const value = tokens[i + 1];
    if (flag === '-H' || flag === '--header') {
      const colon = value.indexOf(':');
      const name = value.slice(0, colon).trim().toLowerCase();
      if (colon > 0 && KEEP.has(name)) headers[name] = value.slice(colon + 1).trim();
      i++;
    } else if (flag === '-b' || flag === '--cookie') {
      headers.cookie = value;
      i++;
    }
  }
  if (!headers.authorizationtoken) throw new Error('No "authorizationtoken" header in the paste. Copy the request as cURL again.');
  if (!headers.cookie) throw new Error('No cookies in the paste. Use "Copy as cURL", not "Copy as fetch".');
  return headers;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** "Today", "Yesterday" or "07 Dec, 2026" (Indian time) as yyyy-mm-dd; null if unrecognised. */
export function parseReceivedOn(value: unknown, now: Date): string | null {
  const text = String(value ?? '').trim().toLowerCase();
  const daysAgo = text === 'today' ? 0 : text === 'yesterday' ? 1 : null;
  if (daysAgo !== null) return new Date(now.getTime() + IST_OFFSET_MS - daysAgo * 86_400_000).toISOString().slice(0, 10);

  const m = /^(\d{1,2}) ([a-z]{3})[a-z]*,? (\d{4})$/.exec(text);
  const month = m ? MONTHS.indexOf(m[2]) + 1 : 0;
  return m && month ? `${m[3]}-${String(month).padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
}

type Json = Record<string, unknown>;

const obj = (v: unknown): Json => (v && typeof v === 'object' ? (v as Json) : {});
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const num = (v: unknown) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/** One 99acres record as a row of acres99_responses. */
export function toRow(key: string, record: unknown, now: Date) {
  const r = obj(record);
  const contact = obj(r.contactDetails);
  const query = obj(r.queryC2V);
  const product = obj(query.productDetails);
  const receivedOn = parseReceivedOn(query.receivedOn, now);
  return {
    response_key: key,
    name: str(contact.name),
    phone: str(contact.phone),
    email: str(contact.email),
    // Left out when unrecognised, so a date saved by an earlier sync is kept.
    ...(receivedOn && { received_on: receivedOn }),
    listing: str(product.compactLabel),
    property_type: str(product.propertyTypeLabel),
    bedrooms: num(product.bedRoomNumber),
    locality: str(product.locationName),
    city: str(product.cityName),
    price: str(product.priceForDisplay),
    status: str(obj(query.action).responseStatusLabel),
    lead_score: num(r.leadScore),
    enquiry_count: num(r.count),
    raw: r,
    synced_at: now.toISOString(),
  };
}

/**
 * What a reply without leads said, for the error message: its short top-level values and the names
 * of anything nested (never nested values, which could hold people's details).
 */
export function describeReply(data: unknown): string {
  const parts = (value: unknown, prefix = ''): string[] =>
    Object.entries(obj(value)).flatMap(([key, v]) => {
      if (v && typeof v === 'object') {
        return prefix ? [`${prefix}${key}={…}`] : parts(v, `${key}.`);
      }
      return v === null ? [] : [`${prefix}${key}=${String(v).slice(0, 150)}`];
    });
  return parts(data).join(', ').slice(0, 600) || JSON.stringify(data)?.slice(0, 100) || 'nothing';
}

/** The records of one page, keyed by 99acres's response key, and the total it reports. */
export function readPage(data: unknown): { records: [string, unknown][]; total: number } {
  const body = obj(obj(data).data);
  const total = num(obj(body.paging).totalResultsCount);
  // "tupples" is the server's spelling.
  if (total === null || !('tupples' in body)) {
    throw new Error(`99acres sent no lead list. It replied: ${describeReply(data)}`);
  }
  return { records: Object.entries(obj(body.tupples)), total };
}
