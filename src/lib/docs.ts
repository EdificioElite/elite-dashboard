const DOCS_BASE = 'https://docs.edificioelite.com';
const DOCS_ORIGIN = new URL(DOCS_BASE).origin;

export function sanitizeDocsPath(value: string | null): string {
  if (!value) return '/';
  try {
    const url = new URL(value, DOCS_BASE);
    if (url.origin !== DOCS_ORIGIN) return '/';
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return '/';
  }
}

export function docsNextFromSearch(search: string): string | null {
  const next = new URLSearchParams(search).get('next');
  if (!next) return null;
  try {
    const url = new URL(next, DOCS_BASE);
    if (url.origin !== DOCS_ORIGIN) return null;
    return `${url.pathname}${url.search}${url.hash}` || '/';
  } catch {
    return null;
  }
}
