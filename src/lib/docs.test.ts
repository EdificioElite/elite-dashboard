import { describe, it, expect } from 'vitest';
import { docsNextFromSearch, sanitizeDocsPath } from './docs';

describe('sanitizeDocsPath', () => {
  it('rejects protocol-relative urls', () => {
    expect(sanitizeDocsPath('//evil.com')).toBe('/');
  });

  it('rejects absolute urls', () => {
    expect(sanitizeDocsPath('https://evil.com')).toBe('/');
  });

  it('keeps a local path with query', () => {
    expect(sanitizeDocsPath('/infra/x?y=1')).toBe('/infra/x?y=1');
  });

  it('defaults to the root', () => {
    expect(sanitizeDocsPath(null)).toBe('/');
  });

  it('neutralizes control characters and backslashes', () => {
    expect(sanitizeDocsPath('/\t/evil.com')).toBe('/');
    expect(sanitizeDocsPath('/\n/evil.com')).toBe('/');
    expect(sanitizeDocsPath('/\r/evil.com')).toBe('/');
    expect(sanitizeDocsPath('/\\evil.com')).toBe('/');
  });
});

describe('docsNextFromSearch', () => {
  it('extracts the path from a docs url', () => {
    const search =
      '?next=' + encodeURIComponent('https://docs.edificioelite.com/infra/x?y=1');
    expect(docsNextFromSearch(search)).toBe('/infra/x?y=1');
  });

  it('rejects another host', () => {
    const search =
      '?next=' + encodeURIComponent('https://evil.example/infra/x');
    expect(docsNextFromSearch(search)).toBeNull();
  });

  it('accepts a relative path', () => {
    expect(docsNextFromSearch('?next=%2Finfra%2Fx')).toBe('/infra/x');
  });

  it('returns null without next', () => {
    expect(docsNextFromSearch('')).toBeNull();
  });

  it('rejects encoded control characters and backslashes', () => {
    expect(docsNextFromSearch('?next=%2F%09%2Fevil.com')).toBeNull();
    expect(docsNextFromSearch('?next=%2F%0A%2Fevil.com')).toBeNull();
    expect(docsNextFromSearch('?next=%2F%0D%2Fevil.com')).toBeNull();
    expect(docsNextFromSearch('?next=%2F%5Cevil.com')).toBeNull();
  });
});
