import { describe, expect, it } from 'vitest';
import { fetchAll } from './fetchAll';

describe('fetchAll', () => {
  it('reads past the server limit, even when that limit is smaller than the batch asked for', async () => {
    const all = Array.from({ length: 2345 }, (_, i) => i);
    for (const max of [500, 1000]) {
      const got = await fetchAll(async (from, to) => ({ data: all.slice(from, Math.min(to + 1, from + max)), error: null }));
      expect(got).toEqual(all);
    }
  });
  it('throws the query error', async () => {
    await expect(fetchAll(async () => ({ data: null, error: new Error('nope') }))).rejects.toThrow('nope');
  });
});
